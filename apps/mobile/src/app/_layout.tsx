import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { warmUpDeviceAttestation } from "@/lib/attestation";
import { subscribeToNotificationResponses } from "@/lib/notifications";
import { AppFlowProvider } from "@/state/AppFlowContext";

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
  useEffect(() => {
    void warmUpDeviceAttestation();
  }, []);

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
              <Stack.Screen
                name="community-pin/[id]"
                options={{
                  presentation: "formSheet",
                  headerShown: false,
                  sheetAllowedDetents: [0.55, 0.85],
                  sheetInitialDetentIndex: 0,
                  sheetGrabberVisible: true,
                  sheetLargestUndimmedDetentIndex: 0,
                  sheetCornerRadius: 24,
                }}
              />
              <Stack.Screen
                name="add-community-pin"
                options={{
                  presentation: "formSheet",
                  headerShown: false,
                  sheetAllowedDetents: [0.75, 0.95],
                  sheetInitialDetentIndex: 0,
                  sheetGrabberVisible: true,
                  sheetCornerRadius: 24,
                }}
              />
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
