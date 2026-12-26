import { isSafeAvatarUrl } from "@second-home/shared";
import { Image } from "expo-image";
import { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { COLORS } from "@/theme/tokens";

export type MemberAvatarProps = {
  firstName: string;
  avatarUrl: string | null | undefined;
  size: number;
  backgroundColor?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

function getInitial(firstName: string): string {
  return firstName.trim().slice(0, 1).toUpperCase() || "?";
}

export function MemberAvatar({
  firstName,
  avatarUrl,
  size,
  backgroundColor = COLORS.primary,
  style,
  textStyle,
}: MemberAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const safeUrl = isSafeAvatarUrl(avatarUrl) ? avatarUrl!.trim() : null;
  const shouldRenderImage = safeUrl !== null && failedUrl !== safeUrl;

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor,
        },
        style,
      ]}
    >
      {shouldRenderImage ? (
        <Image
          source={{ uri: safeUrl }}
          style={styles.image}
          contentFit="cover"
          transition={150}
          accessibilityLabel={`${firstName}'s avatar`}
          onError={() => setFailedUrl(safeUrl)}
        />
      ) : (
        <Text style={[styles.initial, textStyle]}>{getInitial(firstName)}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  image: {
    width: "100%",
    height: "100%",
  },
  initial: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
});
