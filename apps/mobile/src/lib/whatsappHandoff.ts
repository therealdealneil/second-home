import * as Linking from "expo-linking";

export async function openWhatsappUrl(url: string): Promise<boolean> {
  if (!url.startsWith("https://wa.me/")) {
    return false;
  }
  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      return false;
    }
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
