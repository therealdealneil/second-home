import { Ionicons } from "@expo/vector-icons";
import type { LiveConnectionRecord } from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { AppBottomSheet } from "@/components/AppBottomSheet";
import { SheetScrollView } from "@/components/SheetScrollView";
import { dismissOrReturnHome } from "@/lib/navigation";
import { openWhatsappUrl } from "@/lib/whatsappHandoff";
import { useAppFlow } from "@/state/AppFlowContext";

export default function IncomingRequestsSheet() {
  const router = useRouter();
  const {
    state,
    isHydrated,
    incomingPendingRequests,
    liveConnectionsByUserId,
    respondToConnectionRequest,
    getWhatsappHandoffLink,
    refreshLiveConnections,
  } = useAppFlow();

  const [busyCounts, setBusyCounts] = useState<Record<string, number>>({});
  const [recentlyAcceptedIds, setRecentlyAcceptedIds] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isHydrated) {
    return null;
  }

  if (!state.isAuthenticated) {
    return <Redirect href="/" />;
  }

  const recentlyAccepted = recentlyAcceptedIds
    .map((userId) => liveConnectionsByUserId[userId])
    .filter((conn): conn is LiveConnectionRecord => conn?.status === "accepted");

  function beginBusy(connectionId: string) {
    setBusyCounts((prev) => ({ ...prev, [connectionId]: (prev[connectionId] ?? 0) + 1 }));
  }

  function endBusy(connectionId: string) {
    setBusyCounts((prev) => {
      const nextCount = (prev[connectionId] ?? 0) - 1;
      if (nextCount > 0) {
        return { ...prev, [connectionId]: nextCount };
      }
      const next = { ...prev };
      delete next[connectionId];
      return next;
    });
  }

  async function handleRespond(req: LiveConnectionRecord, action: "accept" | "decline") {
    beginBusy(req.connectionId);
    setErrorMessage(null);
    try {
      await respondToConnectionRequest({
        connectionId: req.connectionId,
        userId: req.counterpartUserId,
        action,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (action === "accept") {
        setRecentlyAcceptedIds((prev) =>
          prev.includes(req.counterpartUserId) ? prev : [...prev, req.counterpartUserId],
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to update request.");
    } finally {
      endBusy(req.connectionId);
    }
  }

  async function handleOpenWhatsapp(conn: LiveConnectionRecord) {
    beginBusy(conn.connectionId);
    setErrorMessage(null);
    try {
      const url = await getWhatsappHandoffLink(conn.connectionId);
      const opened = await openWhatsappUrl(url);
      if (!opened) {
        setErrorMessage(
          `WhatsApp is unavailable on this device. Handoff link verified for ${conn.counterpartFirstName}.`,
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to open WhatsApp handoff.");
    } finally {
      endBusy(conn.connectionId);
    }
  }

  return (
    <AppBottomSheet snapPoints={["65%", "90%"]}>
      <SheetScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        bottomPadding={20}
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.eyebrow}>INCOMING INTRODUCTIONS</Text>
            <Text style={styles.title}>Connection Requests</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh requests"
            style={styles.refreshBtn}
            onPress={() => void refreshLiveConnections()}
          >
            <Ionicons name="refresh" size={18} color="#0F172A" />
          </Pressable>
        </View>

        {errorMessage ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {recentlyAccepted.map((conn) => (
          <View key={conn.connectionId} style={styles.acceptedCard}>
            <Text style={styles.acceptedTitle}>Connected with {conn.counterpartFirstName}!</Text>
            <Text style={styles.acceptedSub}>From {conn.counterpartHometownName}</Text>
            <Pressable
              style={styles.whatsappBtn}
              disabled={(busyCounts[conn.connectionId] ?? 0) > 0}
              onPress={() => void handleOpenWhatsapp(conn)}
            >
              {(busyCounts[conn.connectionId] ?? 0) > 0 ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
              )}
              <Text style={styles.whatsappBtnText}>
                Message {conn.counterpartFirstName} on WhatsApp
              </Text>
            </Pressable>
          </View>
        ))}

        {incomingPendingRequests.length === 0 && recentlyAccepted.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="mail-open-outline" size={26} color="#64748B" />
            <Text style={styles.emptyTitle}>No pending introductions</Text>
            <Text style={styles.emptyBody}>
              When a neighbor from Gujarat says hello, you can accept or decline here and jump
              straight into WhatsApp.
            </Text>
          </View>
        ) : (
          incomingPendingRequests.map((req) => {
            const isBusy = (busyCounts[req.connectionId] ?? 0) > 0;
            return (
              <View key={req.connectionId} style={styles.requestCard}>
                <View style={styles.cardHeader}>
                  <Text style={styles.senderName}>{req.counterpartFirstName}</Text>
                  <Text style={styles.senderOrigin}>{req.counterpartHometownName}</Text>
                </View>
                <Text style={styles.icebreakerText}>&ldquo;{req.icebreakerText}&rdquo;</Text>
                <View style={styles.actionsRow}>
                  <Pressable
                    style={[styles.acceptBtn, isBusy && styles.buttonDisabled]}
                    disabled={isBusy}
                    onPress={() => void handleRespond(req, "accept")}
                  >
                    {isBusy ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.acceptBtnText}>Accept</Text>
                    )}
                  </Pressable>
                  <Pressable
                    style={[styles.declineBtn, isBusy && styles.buttonDisabled]}
                    disabled={isBusy}
                    onPress={() => void handleRespond(req, "decline")}
                  >
                    <Text style={styles.declineBtnText}>Decline</Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}

        <Pressable style={styles.closeBtn} onPress={() => dismissOrReturnHome(router)}>
          <Text style={styles.closeBtnText}>Close</Text>
        </Pressable>
      </SheetScrollView>
    </AppBottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  scrollContent: {
    padding: 24,
    gap: 14,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    color: "#0F766E",
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
    color: "#0F172A",
  },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  errorBanner: {
    backgroundColor: "#FEF2F2",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  errorText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#B91C1C",
  },
  acceptedCard: {
    backgroundColor: "#F0FDF4",
    borderRadius: 16,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  acceptedTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#14532D",
  },
  acceptedSub: {
    fontSize: 13,
    color: "#15803D",
    fontWeight: "600",
  },
  whatsappBtn: {
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#16A34A",
    borderRadius: 12,
    paddingVertical: 12,
  },
  whatsappBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  emptyCard: {
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 24,
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
  },
  emptyBody: {
    fontSize: 13,
    lineHeight: 19,
    color: "#475569",
    textAlign: "center",
  },
  requestCard: {
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  cardHeader: {
    gap: 2,
  },
  senderName: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
  },
  senderOrigin: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0F766E",
  },
  icebreakerText: {
    fontSize: 13,
    lineHeight: 19,
    color: "#334155",
    fontStyle: "italic",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  acceptBtn: {
    flex: 1,
    backgroundColor: "#0F766E",
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  acceptBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  declineBtn: {
    flex: 1,
    backgroundColor: "#E2E8F0",
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  declineBtnText: {
    color: "#0F172A",
    fontSize: 14,
    fontWeight: "600",
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  closeBtn: {
    backgroundColor: "#F1F5F9",
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: "center",
  },
  closeBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
});
