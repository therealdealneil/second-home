import {
  AVATAR_MAX_BYTES,
  extractOwnedAvatarStoragePath,
  isSafeAvatarUrl,
} from "@second-home/shared";
import * as Crypto from "expo-crypto";
import {
  ImageManipulator,
  SaveFormat,
  type ImageRef,
  type ImageResult,
} from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { requireSupabase } from "./auth";
import { getSupabaseClient } from "./supabase";

const AVATAR_MAX_DIMENSION_PX = 512;
const AVATAR_JPEG_QUALITY = 0.8;

export type PreparedAvatar = {
  uri: string;
  arrayBuffer: ArrayBuffer;
  byteLength: number;
};

export type UploadedAvatar = {
  publicUrl: string;
  storagePath: string;
};

/**
 * Picks or captures a square 1:1 photo and ALWAYS re-encodes it through
 * `expo-image-manipulator` (max 512x512 JPEG, quality 0.8) so EXIF/GPS metadata
 * is completely stripped before uploading.
 */
export async function pickAndPrepareAvatar(
  source: "library" | "camera",
): Promise<PreparedAvatar | null> {
  if (source === "camera") {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      throw new Error("Camera permission is required to take a profile photo.");
    }
  } else {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      throw new Error("Photo library permission is required to choose a profile photo.");
    }
  }

  const pickerOptions: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.9,
    exif: false,
  };

  const result =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(pickerOptions)
      : await ImagePicker.launchImageLibraryAsync(pickerOptions);

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  if (!asset?.uri) {
    throw new Error("Unable to read the selected image.");
  }

  // Re-encode via ImageManipulator to guarantee EXIF/GPS stripping and cap size.
  const context = ImageManipulator.manipulate(asset.uri, {
    maxWidth: AVATAR_MAX_DIMENSION_PX,
    maxHeight: AVATAR_MAX_DIMENSION_PX,
  });
  let imageRef: ImageRef | null = null;
  let rendered: ImageResult;
  try {
    imageRef = await context.renderAsync();
    rendered = await imageRef.saveAsync({
      compress: AVATAR_JPEG_QUALITY,
      format: SaveFormat.JPEG,
    });
  } finally {
    imageRef?.release?.();
    context.release?.();
  }

  const response = await fetch(rendered.uri);
  if (!response.ok) {
    throw new Error("Unable to prepare the selected photo for upload.");
  }
  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength === 0) {
    throw new Error("The selected photo appears to be empty.");
  }
  if (arrayBuffer.byteLength > AVATAR_MAX_BYTES) {
    throw new Error("Photo is still larger than 2 MB. Please choose a different photo.");
  }

  return {
    uri: rendered.uri,
    arrayBuffer,
    byteLength: arrayBuffer.byteLength,
  };
}

/**
 * Uploads an EXIF-stripped JPEG avatar to `avatars/<userId>/<uuid>.jpg`.
 */
export async function uploadPreparedAvatar(params: {
  userId: string;
  arrayBuffer: ArrayBuffer;
}): Promise<UploadedAvatar> {
  const supabase = requireSupabase();
  const filename = `${Crypto.randomUUID()}.jpg`;
  const storagePath = `${params.userId}/${filename}`;

  const { error: uploadError } = await supabase.storage
    .from("avatars")
    .upload(storagePath, params.arrayBuffer, {
      contentType: "image/jpeg",
      cacheControl: "31536000",
      upsert: false,
    });

  if (uploadError) {
    throw new Error(uploadError.message || "Unable to upload profile photo right now.");
  }

  const { data: publicUrlData } = supabase.storage.from("avatars").getPublicUrl(storagePath);
  const publicUrl = publicUrlData.publicUrl;
  if (!isSafeAvatarUrl(publicUrl)) {
    await removeStoragePath(storagePath);
    throw new Error("Avatar storage returned an invalid URL.");
  }

  return { publicUrl, storagePath };
}

/**
 * Best-effort removal of a specific Storage object path (used for cleaning up
 * staged uploads when the user cancels or when DB profile persistence fails).
 */
export async function removeStoragePath(storagePath: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase || !storagePath) {
    return;
  }
  await supabase.storage
    .from("avatars")
    .remove([storagePath])
    .catch(() => undefined);
}

/**
 * Best-effort removal of an old avatar URL if it belongs to `userId` inside `avatars`.
 */
export async function removeOwnedStorageAvatar(
  avatarUrl: string | null | undefined,
  userId: string,
): Promise<void> {
  const path = extractOwnedAvatarStoragePath(avatarUrl, userId);
  if (!path) {
    return;
  }
  await removeStoragePath(path);
}
