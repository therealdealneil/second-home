import { createScopedSentryScrubbers } from "@second-home/shared";
import * as Sentry from "@sentry/react-native";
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

const { scrubBreadcrumb, scrubEvent, scrubLog, scrubSpan } = createScopedSentryScrubbers();

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: process.env.EXPO_PUBLIC_APP_ENV ?? (__DEV__ ? "development" : "production"),
  tracesSampleRate: __DEV__ ? 1.0 : 0.1,
  profilesSampleRate: __DEV__ ? 1.0 : 0.1,
  enableLogs: true,
  logsOrigin: "js",
  enableNativeCrashHandling: false,
  enableAppHangTracking: false,
  integrations: [Sentry.mobileReplayIntegration()],
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
  beforeSend: (event) => scrubEvent(event),
  beforeSendTransaction: (event) => scrubEvent(event),
  beforeBreadcrumb: (breadcrumb) =>
    breadcrumb.category === "touch" || breadcrumb.category === "ui.multiClick"
      ? null
      : scrubBreadcrumb(breadcrumb),
  beforeSendSpan: (span) => scrubSpan(span),
  beforeSendLog: (log) => scrubLog(log),
});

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

function RootLayout() {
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
              <Stack.Screen name="community-pin/[id]" options={SHEET_SCREEN_OPTIONS} />
              <Stack.Screen name="add-community-pin" options={SHEET_SCREEN_OPTIONS} />
            </Stack>
          </AppFlowProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

export default Sentry.wrap(RootLayout);

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
