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
              <Stack.Screen
                name="auth"
                options={{
                  presentation: "formSheet",
                  headerShown: false,
                  sheetAllowedDetents: [0.65, 0.9],
                  sheetInitialDetentIndex: 0,
                  sheetGrabberVisible: true,
                  sheetCornerRadius: 24,
                }}
              />
              <Stack.Screen
                name="household/[id]"
                options={{
                  presentation: "formSheet",
                  headerShown: false,
                  sheetAllowedDetents: [0.55, 0.9],
                  sheetInitialDetentIndex: 0,
                  sheetGrabberVisible: true,
                  sheetLargestUndimmedDetentIndex: 0,
                  sheetCornerRadius: 24,
                }}
              />
              <Stack.Screen
                name="filters"
                options={{
                  presentation: "formSheet",
                  headerShown: false,
                  sheetAllowedDetents: [0.7, 0.9],
                  sheetInitialDetentIndex: 0,
                  sheetGrabberVisible: true,
                  sheetCornerRadius: 24,
                }}
              />
              <Stack.Screen
                name="waitlist"
                options={{
                  presentation: "formSheet",
                  headerShown: false,
                  sheetAllowedDetents: [0.7, 0.9],
                  sheetInitialDetentIndex: 0,
                  sheetGrabberVisible: true,
                  sheetCornerRadius: 24,
                }}
              />
              <Stack.Screen
                name="account"
                options={{
                  presentation: "formSheet",
                  headerShown: false,
                  sheetAllowedDetents: [0.8, 0.92],
                  sheetInitialDetentIndex: 0,
                  sheetGrabberVisible: true,
                  sheetCornerRadius: 24,
                }}
              />
              <Stack.Screen
                name="requests"
                options={{
                  presentation: "formSheet",
                  headerShown: false,
                  sheetAllowedDetents: [0.65, 0.9],
                  sheetInitialDetentIndex: 0,
                  sheetGrabberVisible: true,
                  sheetCornerRadius: 24,
                }}
              />
              <Stack.Screen
                name="hometown-card"
                options={{
                  presentation: "formSheet",
                  headerShown: false,
                  sheetAllowedDetents: [0.85, 0.95],
                  sheetInitialDetentIndex: 0,
                  sheetGrabberVisible: true,
                  sheetCornerRadius: 24,
                }}
              />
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
