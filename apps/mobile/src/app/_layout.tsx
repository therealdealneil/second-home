import { Lora_600SemiBold, Lora_600SemiBold_Italic, Lora_700Bold } from "@expo-google-fonts/lora";
import { useFonts } from "expo-font";
import { Stack, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { warmUpDeviceAttestation } from "@/lib/attestation";
import { subscribeToNotificationResponses } from "@/lib/notifications";
import { AppFlowProvider } from "@/state/AppFlowContext";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function NotificationNavigationBridge() {
  const router = useRouter();
  useEffect(() => subscribeToNotificationResponses(router), [router]);
  return null;
}

export const unstable_settings = {
  initialRouteName: "index",
};

const SHEET_SCREEN_OPTIONS = {
  presentation: "transparentModal" as const,
  animation: "none" as const,
  headerShown: false,
  contentStyle: { backgroundColor: "transparent" },
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Lora_600SemiBold,
    Lora_600SemiBold_Italic,
    Lora_700Bold,
  });

  useEffect(() => {
    void warmUpDeviceAttestation();
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [fontError, fontsLoaded]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaProvider>
          <AppFlowProvider>
            <NotificationNavigationBridge />
            <StatusBar style="dark" />
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen
                name="join-household"
                options={{ headerShown: false, animation: "none" }}
              />
              <Stack.Screen name="auth" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="household/[id]" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="filters" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="waitlist" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="account" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="edit-profile" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="connections" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="requests" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="hometown-card" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="community-pin/[id]" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="add-community-pin" options={SHEET_SCREEN_OPTIONS} />
            </Stack>
          </AppFlowProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
