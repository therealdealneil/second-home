import { describe, expect, it } from "vitest";
import {
  ExpoPushTokenSchema,
  NotificationDeepLinkPayloadSchema,
  NotifyConnectionEventRequestSchema,
  RegisterPushTokenSchema,
} from "./notifications";

describe("notification schemas", () => {
  it("validates Expo push tokens", () => {
    expect(ExpoPushTokenSchema.safeParse("ExponentPushToken[abcDEF_1234-56]").success).toBe(true);
    expect(ExpoPushTokenSchema.safeParse("ExpoPushToken[abcDEF_1234-56]").success).toBe(true);
    expect(ExpoPushTokenSchema.safeParse("not-a-token").success).toBe(false);
    expect(ExpoPushTokenSchema.safeParse("ExponentPushToken[short]").success).toBe(false);
  });

  it("validates RegisterPushToken and NotifyConnectionEventRequest", () => {
    expect(
      RegisterPushTokenSchema.safeParse({
        expoPushToken: "ExponentPushToken[abcDEF_1234-56]",
        platform: "ios",
      }).success,
    ).toBe(true);

    expect(
      NotifyConnectionEventRequestSchema.safeParse({
        connectionId: "10000000-0000-4000-8000-000000000001",
        event: "accepted",
      }).success,
    ).toBe(true);

    expect(
      NotifyConnectionEventRequestSchema.safeParse({
        connectionId: "10000000-0000-4000-8000-000000000001",
        event: "declined",
      }).success,
    ).toBe(false);
  });

  it("validates NotificationDeepLinkPayload variants", () => {
    expect(
      NotificationDeepLinkPayloadSchema.safeParse({
        type: "connection_request",
      }).success,
    ).toBe(true);
    expect(
      NotificationDeepLinkPayloadSchema.safeParse({
        type: "connection_accepted",
        householdId: "10000000-0000-4000-8000-000000000001",
      }).success,
    ).toBe(true);
    expect(
      NotificationDeepLinkPayloadSchema.safeParse({
        type: "unknown_type",
      }).success,
    ).toBe(false);
  });
});
