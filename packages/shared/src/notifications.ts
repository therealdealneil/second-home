import { z } from "zod";

export const ExpoPushTokenSchema = z
  .string()
  .trim()
  .regex(
    /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{8,128}\]$/,
    "Invalid Expo push token format.",
  );
export type ExpoPushToken = z.infer<typeof ExpoPushTokenSchema>;

export const RegisterPushTokenSchema = z.object({
  expoPushToken: ExpoPushTokenSchema,
  platform: z.enum(["ios", "android"]),
});
export type RegisterPushToken = z.infer<typeof RegisterPushTokenSchema>;

export const NotifyConnectionEventRequestSchema = z.object({
  connectionId: z.string().uuid(),
  event: z.literal("accepted"),
});
export type NotifyConnectionEventRequest = z.infer<typeof NotifyConnectionEventRequestSchema>;

export const NotificationDeepLinkPayloadSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("connection_request"),
    connectionId: z.string().uuid().optional(),
  }),
  z.object({
    type: z.literal("connection_accepted"),
    connectionId: z.string().uuid().optional(),
    householdId: z.string().uuid().optional(),
  }),
  z.object({
    type: z.literal("new_match"),
    householdId: z.string().uuid().optional(),
  }),
]);
export type NotificationDeepLinkPayload = z.infer<typeof NotificationDeepLinkPayloadSchema>;
