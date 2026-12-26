import { withSentry } from "@sentry/react-native/expo";
import type { ConfigContext, ExpoConfig } from "expo/config";

function buildGoogleIosUrlScheme(iosClientId: string | undefined): string | null {
  const trimmed = iosClientId?.trim();
  if (!trimmed) {
    return null;
  }
  const suffix = ".apps.googleusercontent.com";
  const prefix = trimmed.endsWith(suffix) ? trimmed.slice(0, -suffix.length) : trimmed;
  return prefix ? `com.googleusercontent.apps.${prefix}` : null;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const iosUrlScheme = buildGoogleIosUrlScheme(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID);
  const plugins = (config.plugins ?? []).map((plugin) => {
    if (plugin === "@react-native-google-signin/google-signin" && iosUrlScheme) {
      return ["@react-native-google-signin/google-signin", { iosUrlScheme }] as const;
    }
    return plugin;
  });

  const appAttestEnvironment =
    process.env.EXPO_PUBLIC_APP_ENV === "production" ? "production" : "development";

  return withSentry(
    {
      ...config,
      name: config.name ?? "Second Home",
      slug: config.slug ?? "second-home",
      ios: {
        ...config.ios,
        entitlements: {
          ...config.ios?.entitlements,
          "com.apple.developer.devicecheck.appattest-environment": appAttestEnvironment,
        },
      },
      plugins: plugins as ExpoConfig["plugins"],
    },
    {
      url: "https://sentry.io/",
      project: "second-home-mobile",
      organization: "digital-temple",
      disableAutoUpload: !process.env.SENTRY_AUTH_TOKEN,
    },
  );
};
