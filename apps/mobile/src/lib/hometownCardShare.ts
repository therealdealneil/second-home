import type { HometownCardModel } from "@second-home/shared";
import * as Sharing from "expo-sharing";
import type { ComponentRef, RefObject } from "react";
import { Linking, Platform, Share, type View } from "react-native";
import { captureRef } from "react-native-view-shot";
import { openWhatsappUrl } from "./whatsappHandoff";

export type ShareCardTargetRef = RefObject<ComponentRef<typeof View> | null>;

export type ShareCardImageResult = {
  status: "shared" | "fallback_text" | "unavailable";
  message: string;
};

export type ShareCardTextResult = {
  status: "whatsapp" | "system_share" | "unavailable";
  message: string;
};

/**
 * Captures the Hometown Share Card view as a temporary PNG file on native devices.
 */
export async function captureHometownCardImage(viewRef: ShareCardTargetRef): Promise<string> {
  if (Platform.OS === "web") {
    throw new Error("Image capture is available on iOS and Android devices.");
  }
  const target = viewRef.current;
  if (!target) {
    throw new Error("Share card preview is not ready yet.");
  }

  return await captureRef(target, {
    format: "png",
    quality: 1,
    result: "tmpfile",
  });
}

/**
 * Captures the Hometown Card PNG and opens the OS share sheet (WhatsApp Status / Groups).
 * Falls back to text/link sharing when native file sharing is unavailable.
 */
export async function shareHometownCardImage(
  viewRef: ShareCardTargetRef,
  model: HometownCardModel,
): Promise<ShareCardImageResult> {
  if (Platform.OS === "web" || !(await Sharing.isAvailableAsync())) {
    const fallback = await shareHometownCardText(model);
    if (fallback.status === "unavailable") {
      return {
        status: "unavailable",
        message: "Sharing is unavailable on this device.",
      };
    }
    return {
      status: "fallback_text",
      message: "Image sharing is unavailable here — opened link share instead.",
    };
  }

  const fileUri = await captureHometownCardImage(viewRef);
  await Sharing.shareAsync(fileUri, {
    mimeType: "image/png",
    UTI: "public.png",
    dialogTitle: model.dialogTitle,
  });

  return {
    status: "shared",
    message: "Share sheet opened. Choose WhatsApp Status or a group.",
  };
}

async function isWhatsappAppInstalled(): Promise<boolean> {
  if (Platform.OS === "web") {
    return false;
  }
  try {
    return await Linking.canOpenURL("whatsapp://send");
  } catch {
    return false;
  }
}

/**
 * Shares the pre-filled Hometown Card caption and origin deep link via WhatsApp
 * (`wa.me/?text=...`), falling back to the OS share sheet if WhatsApp is absent.
 */
export async function shareHometownCardText(
  model: HometownCardModel,
): Promise<ShareCardTextResult> {
  if (await isWhatsappAppInstalled()) {
    const openedWhatsapp = await openWhatsappUrl(model.whatsappShareUrl);
    if (openedWhatsapp) {
      return {
        status: "whatsapp",
        message: "WhatsApp opened with your hometown card link.",
      };
    }
  }

  const result = await Share.share({
    message: model.whatsappShareText,
    url: model.shareUrl,
  });

  if (result.action === Share.dismissedAction) {
    return {
      status: "unavailable",
      message: "Share cancelled.",
    };
  }

  return {
    status: "system_share",
    message: "Share sheet opened with your hometown card link.",
  };
}
