import { Ionicons } from "@expo/vector-icons";
import {
  CONNECTION_MAP_VIEW_LABELS,
  LIFE_STAGE_LABELS,
  MAP_PIN_PALETTE,
  MAX_MATCH_RESULTS,
  type ConnectionMapView,
  type DiscoveryFilters,
  type GujaratLocation,
  type HouseholdConnectionBadge,
  type MapRegion,
  type MatchedHouseholdPin,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Animated, FlatList, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { MemberAvatar } from "@/components/MemberAvatar";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

type DiscoveryTopControlsProps = {
  filters: DiscoveryFilters;
  selectedOrigin: GujaratLocation | null;
  mapRegion: MapRegion;
  circleHouseholdsCount?: number;
  showCommunityPins?: boolean;
  communityPinsCount?: number;
  onToggleOriginMode: () => void;
  onCycleConnectionView?: () => void;
  onOpenFilters: () => void;
  onToggleCommunityPins?: () => void;
};

export function DiscoveryTopControls({
  filters,
  selectedOrigin,
  mapRegion,
  circleHouseholdsCount = 0,
  showCommunityPins = true,
  communityPinsCount = 0,
  onToggleOriginMode,
  onCycleConnectionView,
  onOpenFilters,
  onToggleCommunityPins,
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
  const isGujarat = mapRegion === "gujarat";

  return (
    <View pointerEvents="box-none" style={styles.topStrip}>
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
          color={filters.originMode === "exact_town" ? COLORS.white : COLORS.ink}
        />
        <Text
          style={[
            styles.filterPillText,
            filters.originMode === "exact_town" && styles.filterPillTextActive,
          ]}
          numberOfLines={1}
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
            color={connectionViewActive ? COLORS.white : COLORS.ink}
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
        <Ionicons
          name="options"
          size={14}
          color={activeFilterCount > 0 ? COLORS.white : COLORS.ink}
        />
        <Text style={[styles.filterPillText, activeFilterCount > 0 && styles.filterPillTextActive]}>
          {filters.radiusMiles} mi · Filters
          {activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
        </Text>
      </Pressable>

      {!isGujarat && onToggleCommunityPins ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle Taste of Home community spots"
          style={[styles.filterPill, showCommunityPins && styles.spotsPillActive]}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onToggleCommunityPins();
          }}
        >
          <Ionicons
            name="storefront-outline"
            size={14}
            color={showCommunityPins ? COLORS.white : COLORS.ink}
          />
          <Text style={[styles.filterPillText, showCommunityPins && styles.filterPillTextActive]}>
            Spots{communityPinsCount > 0 ? ` (${communityPinsCount})` : ""}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type DiscoveryHeaderActionsProps = {
  incomingRequestsCount: number;
  readyToVouchCount?: number;
  isGhostMode: boolean;
  onOpenConnections: () => void;
  onOpenAccount: () => void;
};

export function DiscoveryHeaderActions({
  incomingRequestsCount,
  readyToVouchCount = 0,
  isGhostMode,
  onOpenConnections,
  onOpenAccount,
}: DiscoveryHeaderActionsProps) {
  return (
    <View style={styles.headerActions}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Connections${incomingRequestsCount > 0 ? `, ${incomingRequestsCount} pending requests` : ""}${readyToVouchCount > 0 ? `, ${readyToVouchCount} ready to vouch` : ""}`}
        style={styles.headerIconBtn}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onOpenConnections();
        }}
      >
        <Ionicons
          name={incomingRequestsCount > 0 ? "mail-unread-outline" : "people-outline"}
          size={19}
          color={COLORS.ink}
        />
        {incomingRequestsCount > 0 ? (
          <View style={styles.requestBadge}>
            <Text style={styles.requestBadgeText}>
              {incomingRequestsCount > 9 ? "9+" : incomingRequestsCount}
            </Text>
          </View>
        ) : readyToVouchCount > 0 ? (
          <View style={styles.ghostDot} />
        ) : null}
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isGhostMode ? "Account settings, Ghost Mode on" : "Account settings"}
        style={styles.headerIconBtn}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onOpenAccount();
        }}
      >
        <Ionicons name="person-outline" size={19} color={COLORS.ink} />
        {isGhostMode ? <View style={styles.ghostDot} /> : null}
      </Pressable>
    </View>
  );
}

type PinSpotFabProps = {
  onPress: () => void;
};

export function PinSpotFab({ onPress }: PinSpotFabProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Pin a community spot"
      style={styles.pinSpotFab}
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
    >
      <Ionicons name="add" size={22} color={COLORS.secondary} />
    </Pressable>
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
      <Image
        source={require("@/assets/images/splash-icon.png")}
        style={styles.corridorLogo}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
      <View style={styles.corridorTileTextCol}>
        <Text style={styles.corridorTitle}>
          <Text style={styles.corridorBrandLead}>{isGujaratView ? "First " : "Second "}</Text>
          <Text
            style={[
              styles.corridorBrandItalic,
              isGujaratView ? styles.corridorBrandGujarat : styles.corridorBrandSanAntonio,
            ]}
          >
            Home
          </Text>
          <Text style={styles.corridorLocationText}>
            {isGujaratView ? " · Gujarat" : " · San Antonio"}
          </Text>
        </Text>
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
              color={isGujaratView ? COLORS.amberDark : COLORS.primary}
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
};

const TRAY_BADGE_CONFIG: Record<
  Exclude<HouseholdConnectionBadge, null>,
  { label: string; bg: string; border: string; text: string }
> = {
  known_friend: {
    label: "Friend",
    bg: COLORS.circleBg,
    border: COLORS.circleBorder,
    text: COLORS.circleText,
  },
  connected: {
    label: "Connected",
    bg: COLORS.whatsappTint,
    border: COLORS.whatsappBorder,
    text: COLORS.whatsappDark,
  },
  incoming_pending: {
    label: "Request",
    bg: COLORS.skyBg,
    border: "#BAE6FD",
    text: COLORS.sky,
  },
  outgoing_pending: {
    label: "Sent",
    bg: COLORS.surfaceAlt,
    border: COLORS.border,
    text: COLORS.muted,
  },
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

  const isLimitReached = !isMyCircle && households.length >= MAX_MATCH_RESULTS;

  return (
    <View style={styles.trayCard}>
      <View style={styles.trayHeader}>
        <Text style={styles.trayTitle}>{trayTitle}</Text>
        {isGhostMode ? <Text style={styles.ghostHint}>Pin paused</Text> : null}
      </View>

      {isLimitReached ? (
        <Text style={styles.limitCueText}>
          Showing {MAX_MATCH_RESULTS} nearest · Filter to narrow
        </Text>
      ) : null}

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
        <FlatList
          horizontal
          data={households}
          keyExtractor={(item) => item.householdId}
          initialNumToRender={6}
          maxToRenderPerBatch={8}
          windowSize={5}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.cardsRow}
          renderItem={({ item }) => {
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
                    <Ionicons name="shield-checkmark" size={14} color={COLORS.secondary} />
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
          }}
        />
      )}
    </View>
  );
}

type ClusterHouseholdsCardProps = {
  households: readonly MatchedHouseholdPin[];
  mapRegion: MapRegion;
  connectionBadgesByHouseholdId?: Readonly<Record<string, HouseholdConnectionBadge>>;
  onSelectHousehold: (householdId: string) => void;
  onClose: () => void;
};

export function ClusterHouseholdsCard({
  households,
  mapRegion,
  connectionBadgesByHouseholdId,
  onSelectHousehold,
  onClose,
}: ClusterHouseholdsCardProps) {
  const isGujarat = mapRegion === "gujarat";

  return (
    <View style={styles.trayCard}>
      <View style={styles.trayHeader}>
        <Text style={styles.trayTitle}>
          {households.length} {households.length === 1 ? "family" : "families"} in this spot
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close cluster list"
          hitSlop={8}
          style={styles.clusterCloseBtn}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onClose();
          }}
        >
          <Ionicons name="close" size={18} color={COLORS.muted} />
        </Pressable>
      </View>

      <FlatList
        data={households}
        keyExtractor={(item) => item.householdId}
        style={styles.clusterList}
        contentContainerStyle={styles.clusterListContent}
        initialNumToRender={6}
        showsVerticalScrollIndicator={false}
        renderItem={({ item, index }) => {
          const lead = item.members[0];
          const originsSummary = Array.from(
            new Set(item.members.map((m) => m.hometownDistrict)),
          ).join(" & ");
          const subtitle = isGujarat
            ? `${originsSummary} · Near ${item.neighborhoodName}`
            : `${item.neighborhoodName} · ~${item.distanceMiles.toFixed(1)} mi`;
          const badgeKey = connectionBadgesByHouseholdId?.[item.householdId] ?? null;
          const badgeConfig = badgeKey ? TRAY_BADGE_CONFIG[badgeKey] : null;
          const avatarBg = MAP_PIN_PALETTE[index % MAP_PIN_PALETTE.length] ?? COLORS.primary;

          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.displayLabel}, ${subtitle}`}
              style={styles.clusterRow}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onSelectHousehold(item.householdId);
              }}
            >
              <MemberAvatar
                firstName={lead?.firstName ?? item.displayLabel}
                avatarUrl={lead?.avatarUrl ?? null}
                size={34}
                backgroundColor={avatarBg}
              />
              <View style={styles.clusterRowText}>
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
                    <Ionicons name="shield-checkmark" size={14} color={COLORS.secondary} />
                  ) : null}
                </View>
                <Text style={styles.clusterRowSub} numberOfLines={1}>
                  {subtitle}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={COLORS.subtle} />
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topStrip: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.hudCard,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.ink,
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  requestBadge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  requestBadgeText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: "700",
  },
  ghostDot: {
    position: "absolute",
    top: 2,
    right: 2,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: COLORS.saffron,
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  pinSpotFab: {
    alignSelf: "flex-end",
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.hudCard,
    borderWidth: 1,
    borderColor: COLORS.secondaryBorder,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.ink,
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  filterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.hudCard,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  filterPillActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  spotsPillActive: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  circlePillActive: {
    backgroundColor: COLORS.circle,
    borderColor: COLORS.circle,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.ink,
  },
  filterPillTextActive: {
    color: COLORS.white,
  },
  trayCard: {
    backgroundColor: COLORS.hudCard,
    borderRadius: 22,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.ink,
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
    fontFamily: FONTS.serifSemiBold,
    fontSize: 15,
    lineHeight: 21,
    color: COLORS.ink,
  },
  ghostHint: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.amberDark,
    backgroundColor: COLORS.amberTint,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  cardsRow: {
    gap: 10,
  },
  householdCard: {
    width: 214,
    backgroundColor: COLORS.white,
    borderRadius: RADII.xl,
    padding: 12,
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 5,
  },
  connBadgeChip: {
    borderRadius: RADII.pill,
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
    color: COLORS.ink,
  },
  householdMeta: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.secondary,
  },
  householdGujaratMeta: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.amberDark,
  },
  corridorTile: {
    backgroundColor: COLORS.hudCard,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.ink,
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
    maxWidth: "100%",
  },
  corridorTileGujarat: {
    borderColor: COLORS.amberBorder,
    backgroundColor: COLORS.amberBg,
  },
  corridorTilePressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
  corridorTileInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  corridorLogo: {
    width: 26,
    height: 26,
    flexShrink: 0,
  },
  corridorTileTextCol: {
    flexShrink: 1,
    gap: 1,
  },
  corridorTitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  corridorBrandLead: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 15,
    color: COLORS.ink,
  },
  corridorBrandItalic: {
    fontFamily: FONTS.serifSemiBoldItalic,
    fontSize: 15,
  },
  corridorBrandSanAntonio: {
    color: COLORS.primary,
  },
  corridorBrandGujarat: {
    color: COLORS.amberDark,
  },
  corridorLocationText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.muted,
  },
  corridorSub: {
    fontSize: 11,
    color: COLORS.muted,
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
    backgroundColor: COLORS.primaryBg,
    borderColor: COLORS.primaryBorder,
  },
  corridorFlipBadgeGujarat: {
    backgroundColor: COLORS.amberTint,
    borderColor: COLORS.amberBorder,
  },
  householdOrigins: {
    fontSize: 11,
    color: COLORS.muted,
  },
  emptyBox: {
    gap: 8,
    paddingVertical: 4,
  },
  emptyText: {
    fontSize: 13,
    color: COLORS.muted,
  },
  emptyActions: {
    flexDirection: "row",
    gap: 8,
  },
  emptyPrimaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADII.pill,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  emptyPrimaryText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.white,
  },
  emptySecondaryBtn: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADII.pill,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptySecondaryText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.ink,
  },
  limitCueText: {
    fontSize: 11,
    fontWeight: "600",
    color: COLORS.subtle,
    paddingHorizontal: 2,
    marginTop: -4,
  },
  clusterCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  clusterList: {
    maxHeight: 220,
  },
  clusterListContent: {
    gap: 8,
  },
  clusterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.white,
    borderRadius: RADII.xl,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  clusterRowText: {
    flex: 1,
    gap: 2,
  },
  clusterRowSub: {
    fontSize: 12,
    color: COLORS.muted,
  },
});
