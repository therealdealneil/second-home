import { Ionicons } from "@expo/vector-icons";
import {
  CONNECTION_MAP_VIEW_LABELS,
  LIFE_STAGE_LABELS,
  type ConnectionMapView,
  type DiscoveryFilters,
  type GujaratLocation,
  type HouseholdConnectionBadge,
  type MapRegion,
  type MatchedHouseholdPin,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

type DiscoveryTopControlsProps = {
  filters: DiscoveryFilters;
  selectedOrigin: GujaratLocation | null;
  isGhostMode: boolean;
  acceptedConnectionsCount?: number;
  circleHouseholdsCount?: number;
  incomingRequestsCount?: number;
  readyToVouchCount?: number;
  showCommunityPins?: boolean;
  communityPinsCount?: number;
  onToggleOriginMode: () => void;
  onCycleConnectionView?: () => void;
  onOpenFilters: () => void;
  onToggleGhostMode: () => void;
  onToggleCommunityPins?: () => void;
  onAddCommunityPin?: () => void;
  onOpenConnections?: () => void;
  onOpenAccount: () => void;
};

export function DiscoveryTopControls({
  filters,
  selectedOrigin,
  isGhostMode,
  acceptedConnectionsCount = 0,
  circleHouseholdsCount = 0,
  incomingRequestsCount = 0,
  readyToVouchCount = 0,
  showCommunityPins = true,
  communityPinsCount = 0,
  onToggleOriginMode,
  onCycleConnectionView,
  onOpenFilters,
  onToggleGhostMode,
  onToggleCommunityPins,
  onAddCommunityPin,
  onOpenConnections,
  onOpenAccount,
}: DiscoveryTopControlsProps) {
  const activeFilterCount =
    filters.ageBrackets.length +
    filters.lifeStages.length +
    (filters.connectionView !== "all" ? 1 : 0);
  const connectionViewActive = filters.connectionView !== "all";
  const connectionViewLabel =
    filters.connectionView === "my_circle"
      ? `My Circle${circleHouseholdsCount > 0 ? ` (${circleHouseholdsCount})` : ""}`
      : filters.connectionView === "new_neighbors"
        ? "New Only"
        : "All Neighbors";
  const connectionViewIcon =
    filters.connectionView === "my_circle"
      ? "people"
      : filters.connectionView === "new_neighbors"
        ? "sparkles-outline"
        : "people-outline";

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.topStrip}
    >
      <Pressable
        style={[styles.filterPill, filters.originMode === "exact_town" && styles.filterPillActive]}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onToggleOriginMode();
        }}
      >
        <Ionicons
          name="compass"
          size={14}
          color={filters.originMode === "exact_town" ? "#FFFFFF" : "#0F172A"}
        />
        <Text
          style={[
            styles.filterPillText,
            filters.originMode === "exact_town" && styles.filterPillTextActive,
          ]}
        >
          {filters.originMode === "exact_town"
            ? (selectedOrigin?.name ?? "Exact Town")
            : "All Gujarat"}
        </Text>
      </Pressable>

      {onCycleConnectionView ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Map connection view: ${CONNECTION_MAP_VIEW_LABELS[filters.connectionView]}. Tap to switch.`}
          style={[
            styles.filterPill,
            filters.connectionView === "my_circle" && styles.circlePillActive,
            filters.connectionView === "new_neighbors" && styles.filterPillActive,
          ]}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onCycleConnectionView();
          }}
        >
          <Ionicons
            name={connectionViewIcon}
            size={14}
            color={connectionViewActive ? "#FFFFFF" : "#0F172A"}
          />
          <Text
            style={[styles.filterPillText, connectionViewActive && styles.filterPillTextActive]}
          >
            {connectionViewLabel}
          </Text>
        </Pressable>
      ) : null}

      <Pressable
        style={[styles.filterPill, activeFilterCount > 0 && styles.filterPillActive]}
        onPress={onOpenFilters}
      >
        <Ionicons name="options" size={14} color={activeFilterCount > 0 ? "#FFFFFF" : "#0F172A"} />
        <Text style={[styles.filterPillText, activeFilterCount > 0 && styles.filterPillTextActive]}>
          {filters.radiusMiles} mi · Filters
          {activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
        </Text>
      </Pressable>

      <Pressable
        style={[styles.filterPill, isGhostMode && styles.ghostPillActive]}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onToggleGhostMode();
        }}
      >
        <Ionicons
          name={isGhostMode ? "eye-off" : "eye"}
          size={14}
          color={isGhostMode ? "#92400E" : "#0F172A"}
        />
        <Text style={[styles.filterPillText, isGhostMode && styles.ghostPillText]}>
          {isGhostMode ? "Ghost Mode On" : "Visible"}
        </Text>
      </Pressable>

      {onToggleCommunityPins ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle Taste of Home community spots"
          style={[styles.filterPill, showCommunityPins && styles.filterPillActive]}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onToggleCommunityPins();
          }}
        >
          <Ionicons
            name="storefront-outline"
            size={14}
            color={showCommunityPins ? "#FFFFFF" : "#0F172A"}
          />
          <Text style={[styles.filterPillText, showCommunityPins && styles.filterPillTextActive]}>
            Spots{communityPinsCount > 0 ? ` (${communityPinsCount})` : ""}
          </Text>
        </Pressable>
      ) : null}

      {showCommunityPins && onAddCommunityPin ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Pin a community spot"
          style={styles.filterPill}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onAddCommunityPin();
          }}
        >
          <Ionicons name="add-circle-outline" size={14} color="#0F766E" />
          <Text style={styles.filterPillText}>Pin Spot</Text>
        </Pressable>
      ) : null}

      {onOpenConnections ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Connections${acceptedConnectionsCount > 0 ? `, ${acceptedConnectionsCount} connected` : ""}${incomingRequestsCount > 0 ? `, ${incomingRequestsCount} pending requests` : ""}${readyToVouchCount > 0 ? `, ${readyToVouchCount} ready to vouch` : ""}`}
          style={[styles.filterPill, incomingRequestsCount > 0 && styles.filterPillActive]}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onOpenConnections();
          }}
        >
          <Ionicons
            name={incomingRequestsCount > 0 ? "mail-unread-outline" : "people-circle-outline"}
            size={15}
            color={incomingRequestsCount > 0 ? "#FFFFFF" : "#0F172A"}
          />
          <Text
            style={[
              styles.filterPillText,
              incomingRequestsCount > 0 && styles.filterPillTextActive,
            ]}
          >
            {incomingRequestsCount > 0
              ? `Connections (${incomingRequestsCount} new)`
              : acceptedConnectionsCount > 0
                ? `Connections (${acceptedConnectionsCount})`
                : "Connections"}
          </Text>
          {readyToVouchCount > 0 ? <View style={styles.vouchDot} /> : null}
        </Pressable>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Account settings"
        style={styles.filterPill}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onOpenAccount();
        }}
      >
        <Ionicons name="person-circle-outline" size={16} color="#0F172A" />
        <Text style={styles.filterPillText}>Account</Text>
      </Pressable>
    </ScrollView>
  );
}

type HomeCorridorTileProps = {
  isDiscovery: boolean;
  isGujaratView: boolean;
  subtitle: string;
  onFlip: () => void;
};

export function HomeCorridorTile({
  isDiscovery,
  isGujaratView,
  subtitle,
  onFlip,
}: HomeCorridorTileProps) {
  const [spinAnim] = useState(() => new Animated.Value(0));

  function handlePress() {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    spinAnim.setValue(0);
    Animated.timing(spinAnim, {
      toValue: 1,
      duration: 320,
      useNativeDriver: true,
    }).start();
    onFlip();
  }

  const rotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "180deg"],
  });

  const content = (
    <View style={styles.corridorTileInner}>
      <View style={styles.corridorTileTextCol}>
        <View style={styles.corridorTitleRow}>
          {isGujaratView ? (
            <>
              <View style={styles.firstEmphasisPill}>
                <Text style={styles.firstEmphasisText}>First</Text>
              </View>
              <Text style={[styles.corridorTitle, styles.corridorTitleGujarat]}>
                Home · Gujarat
              </Text>
            </>
          ) : (
            <Text style={styles.corridorTitle}>Second Home · San Antonio</Text>
          )}
        </View>
        <Text style={styles.corridorSub} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {isDiscovery ? (
        <View
          style={[
            styles.corridorFlipBadge,
            isGujaratView ? styles.corridorFlipBadgeGujarat : styles.corridorFlipBadgeSanAntonio,
          ]}
        >
          <Animated.View style={{ transform: [{ rotate }] }}>
            <Ionicons
              name="swap-horizontal"
              size={14}
              color={isGujaratView ? "#92400E" : "#0F766E"}
            />
          </Animated.View>
        </View>
      ) : null}
    </View>
  );

  if (!isDiscovery) {
    return (
      <View style={[styles.corridorTile, isGujaratView && styles.corridorTileGujarat]}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        isGujaratView
          ? "First Home in Gujarat. Tap to flip map to Second Home in San Antonio"
          : "Second Home in San Antonio. Tap to flip map to First Home in Gujarat"
      }
      style={({ pressed }) => [
        styles.corridorTile,
        isGujaratView && styles.corridorTileGujarat,
        pressed && styles.corridorTilePressed,
      ]}
      onPress={handlePress}
    >
      {content}
    </Pressable>
  );
}

type DiscoveryBottomTrayProps = {
  households: readonly MatchedHouseholdPin[];
  neighborhoodLabel: string;
  mapRegion: MapRegion;
  connectionView?: ConnectionMapView;
  connectionBadgesByHouseholdId?: Readonly<Record<string, HouseholdConnectionBadge>>;
  isGhostMode: boolean;
  onSelectHousehold: (householdId: string) => void;
  onShowAllGujarat: () => void;
  onShowAllNeighbors?: () => void;
  onResetFilters: () => void;
  onOpenShareCard?: () => void;
};

const TRAY_BADGE_CONFIG: Record<
  Exclude<HouseholdConnectionBadge, null>,
  { label: string; bg: string; border: string; text: string }
> = {
  known_friend: { label: "Friend", bg: "#EEF2FF", border: "#C7D2FE", text: "#4338CA" },
  connected: { label: "Connected", bg: "#DCFCE7", border: "#BBF7D0", text: "#15803D" },
  incoming_pending: { label: "Request", bg: "#E0F2FE", border: "#BAE6FD", text: "#0369A1" },
  outgoing_pending: { label: "Sent", bg: "#F1F5F9", border: "#CBD5E1", text: "#475569" },
};

export function DiscoveryBottomTray({
  households,
  neighborhoodLabel,
  mapRegion,
  connectionView = "all",
  connectionBadgesByHouseholdId,
  isGhostMode,
  onSelectHousehold,
  onShowAllGujarat,
  onShowAllNeighbors,
  onResetFilters,
  onOpenShareCard,
}: DiscoveryBottomTrayProps) {
  const isGujarat = mapRegion === "gujarat";
  const isMyCircle = connectionView === "my_circle";
  const isNewOnly = connectionView === "new_neighbors";

  const trayTitle = isMyCircle
    ? isGujarat
      ? `${households.length} connection${households.length !== 1 ? "s" : ""} across Gujarat`
      : `${households.length} connection${households.length !== 1 ? "s" : ""} in your circle`
    : isNewOnly
      ? isGujarat
        ? `${households.length} new neighbor${households.length !== 1 ? "s" : ""} in Gujarat`
        : `${households.length} new household${households.length !== 1 ? "s" : ""} near ${neighborhoodLabel}`
      : isGujarat
        ? `${households.length} San Antonio neighbor${households.length !== 1 ? "s" : ""} in Gujarat`
        : `${households.length} household${households.length !== 1 ? "s" : ""} near ${neighborhoodLabel}`;

  return (
    <View style={styles.trayCard}>
      <View style={styles.trayHeader}>
        <Text style={styles.trayTitle}>{trayTitle}</Text>
        <View style={styles.trayHeaderRight}>
          {isGhostMode ? <Text style={styles.ghostHint}>Pin paused</Text> : null}
          {onOpenShareCard ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share hometown card"
              style={styles.shareCardBtn}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onOpenShareCard();
              }}
            >
              <Ionicons name="share-social-outline" size={13} color="#0F766E" />
              <Text style={styles.shareCardBtnText}>Share Card</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {households.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            {isMyCircle
              ? "No active circle pins to show on the map yet. Connect with neighbors or check Connections for paused pins."
              : isNewOnly
                ? "You're already connected with everyone matching these filters."
                : "No households match these filters within your radius."}
          </Text>
          <View style={styles.emptyActions}>
            {isMyCircle || isNewOnly ? (
              <Pressable
                style={styles.emptyPrimaryBtn}
                onPress={onShowAllNeighbors ?? onResetFilters}
              >
                <Text style={styles.emptyPrimaryText}>Show All Neighbors</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.emptyPrimaryBtn} onPress={onShowAllGujarat}>
                <Text style={styles.emptyPrimaryText}>Show All Gujarat</Text>
              </Pressable>
            )}
            <Pressable style={styles.emptySecondaryBtn} onPress={onResetFilters}>
              <Text style={styles.emptySecondaryText}>Reset Filters</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.cardsRow}
        >
          {households.map((item) => {
            const originsSummary = Array.from(
              new Set(item.members.map((m) => m.hometownDistrict)),
            ).join(" & ");
            const hometownNamesSummary = Array.from(
              new Set(item.members.map((m) => m.hometownName.replace(/, Gujarat$/, ""))),
            ).join(" · ");
            const badgeKey = connectionBadgesByHouseholdId?.[item.householdId] ?? null;
            const badgeConfig = badgeKey ? TRAY_BADGE_CONFIG[badgeKey] : null;
            return (
              <Pressable
                key={item.householdId}
                style={styles.householdCard}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onSelectHousehold(item.householdId);
                }}
              >
                <View style={styles.cardTopRow}>
                  <Text style={styles.householdTitle} numberOfLines={1}>
                    {item.displayLabel}
                  </Text>
                  {badgeConfig ? (
                    <View
                      style={[
                        styles.connBadgeChip,
                        { backgroundColor: badgeConfig.bg, borderColor: badgeConfig.border },
                      ]}
                    >
                      <Text style={[styles.connBadgeText, { color: badgeConfig.text }]}>
                        {badgeConfig.label}
                      </Text>
                    </View>
                  ) : null}
                  {item.isVerifiedLocal ? (
                    <Ionicons name="shield-checkmark" size={14} color="#0F766E" />
                  ) : null}
                </View>
                {isGujarat ? (
                  <>
                    <Text style={styles.householdGujaratMeta} numberOfLines={1}>
                      {hometownNamesSummary}
                    </Text>
                    <Text style={styles.householdOrigins} numberOfLines={1}>
                      Near {item.neighborhoodName} · ~{item.distanceMiles.toFixed(1)} mi
                    </Text>
                  </>
                ) : (
                  <>
                    <Text style={styles.householdMeta} numberOfLines={1}>
                      {LIFE_STAGE_LABELS[item.lifeStage]} · ~{item.distanceMiles.toFixed(1)} mi
                    </Text>
                    <Text style={styles.householdOrigins} numberOfLines={1}>
                      From {originsSummary} · {item.members.length} member
                      {item.members.length !== 1 ? "s" : ""}
                    </Text>
                  </>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  topStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  filterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  filterPillActive: {
    backgroundColor: "#0F766E",
    borderColor: "#0F766E",
  },
  circlePillActive: {
    backgroundColor: "#4F46E5",
    borderColor: "#4F46E5",
  },
  vouchDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#D97706",
  },
  ghostPillActive: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0F172A",
  },
  filterPillTextActive: {
    color: "#FFFFFF",
  },
  ghostPillText: {
    color: "#92400E",
  },
  trayCard: {
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderRadius: 22,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0F172A",
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  trayHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  trayTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },
  trayHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  shareCardBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F0FDFA",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "#99F6E4",
  },
  shareCardBtnText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0F766E",
  },
  ghostHint: {
    fontSize: 11,
    fontWeight: "700",
    color: "#92400E",
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  cardsRow: {
    gap: 10,
  },
  householdCard: {
    width: 214,
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 12,
    gap: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 5,
  },
  connBadgeChip: {
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderWidth: 1,
  },
  connBadgeText: {
    fontSize: 9,
    fontWeight: "700",
  },
  householdTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },
  householdMeta: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0F766E",
  },
  householdGujaratMeta: {
    fontSize: 12,
    fontWeight: "600",
    color: "#B45309",
  },
  corridorTile: {
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0F172A",
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
    maxWidth: "100%",
  },
  corridorTileGujarat: {
    borderColor: "#F59E0B",
    backgroundColor: "rgba(255, 251, 235, 0.98)",
  },
  corridorTilePressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
  corridorTileInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  corridorTileTextCol: {
    flexShrink: 1,
    gap: 1,
  },
  corridorTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  firstEmphasisPill: {
    backgroundColor: "#B45309",
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  firstEmphasisText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: 0.2,
  },
  corridorTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },
  corridorTitleGujarat: {
    color: "#92400E",
  },
  corridorSub: {
    fontSize: 12,
    color: "#475569",
  },
  corridorFlipBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  corridorFlipBadgeSanAntonio: {
    backgroundColor: "#F0FDFA",
    borderColor: "#99F6E4",
  },
  corridorFlipBadgeGujarat: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FCD34D",
  },
  householdOrigins: {
    fontSize: 11,
    color: "#475569",
  },
  emptyBox: {
    gap: 8,
    paddingVertical: 4,
  },
  emptyText: {
    fontSize: 13,
    color: "#475569",
  },
  emptyActions: {
    flexDirection: "row",
    gap: 8,
  },
  emptyPrimaryBtn: {
    backgroundColor: "#0F766E",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  emptyPrimaryText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  emptySecondaryBtn: {
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  emptySecondaryText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#0F172A",
  },
});
