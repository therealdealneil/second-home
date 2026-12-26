import {
  AGE_BRACKETS,
  AGE_BRACKET_LABELS,
  CONNECTION_MAP_VIEWS,
  CONNECTION_MAP_VIEW_LABELS,
  DEFAULT_DISCOVERY_FILTERS,
  DISCOVERY_RADIUS_OPTIONS_MILES,
  LIFE_STAGES,
  LIFE_STAGE_LABELS,
  type AgeBracket,
  type ConnectionMapView,
  type DiscoveryRadiusMiles,
  type LifeStage,
  type OriginMatchMode,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppBottomSheet, useAppBottomSheetClose } from "@/components/AppBottomSheet";
import { SheetHeader } from "@/components/SheetHeader";
import { SheetScrollView } from "@/components/SheetScrollView";
import { useAppFlow } from "@/state/AppFlowContext";
import { COLORS, RADII } from "@/theme/tokens";

export default function FiltersSheet() {
  return (
    <AppBottomSheet snapPoints={["70%", "90%"]}>
      <FiltersSheetBody />
    </AppBottomSheet>
  );
}

function FiltersSheetBody() {
  const closeSheet = useAppBottomSheetClose();
  const { state, updateFilters } = useAppFlow();

  function setOriginMode(originMode: OriginMatchMode) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    updateFilters({ originMode });
  }

  function setConnectionView(connectionView: ConnectionMapView) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    updateFilters({ connectionView });
  }

  function setRadius(radiusMiles: DiscoveryRadiusMiles) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    updateFilters({ radiusMiles });
  }

  function toggleAgeBracket(bracket: AgeBracket) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const current = state.filters.ageBrackets;
    const next = current.includes(bracket)
      ? current.filter((b) => b !== bracket)
      : [...current, bracket];
    updateFilters({ ageBrackets: next });
  }

  function toggleLifeStage(stage: LifeStage) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const current = state.filters.lifeStages;
    const next = current.includes(stage) ? current.filter((s) => s !== stage) : [...current, stage];
    updateFilters({ lifeStages: next });
  }

  const hasCustomFilters =
    state.filters.connectionView !== DEFAULT_DISCOVERY_FILTERS.connectionView ||
    state.filters.originMode !== DEFAULT_DISCOVERY_FILTERS.originMode ||
    state.filters.radiusMiles !== DEFAULT_DISCOVERY_FILTERS.radiusMiles ||
    state.filters.ageBrackets.length > 0 ||
    state.filters.lifeStages.length > 0;

  return (
    <SheetScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      bottomPadding={20}
    >
      <SheetHeader
        eyebrow="DISCOVERY FILTERS"
        title="Filter Matches"
        onClose={closeSheet}
        rightActions={
          hasCustomFilters ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset filters"
              hitSlop={8}
              style={styles.resetButton}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                updateFilters(DEFAULT_DISCOVERY_FILTERS);
              }}
            >
              <Text style={styles.resetButtonText}>Reset</Text>
            </Pressable>
          ) : null
        }
      />
      <Text style={styles.sectionLabel}>Who to Show</Text>
      <View style={styles.pillsRow}>
        {CONNECTION_MAP_VIEWS.map((view) => {
          const selected = state.filters.connectionView === view;
          return (
            <Pressable
              key={view}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              style={[styles.pill, selected && styles.pillSelected]}
              onPress={() => setConnectionView(view)}
            >
              <Text style={[styles.pillText, selected && styles.pillTextSelected]}>
                {CONNECTION_MAP_VIEW_LABELS[view]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.sectionLabel}>Origin Match</Text>
      <View style={styles.pillsRow}>
        <Pressable
          style={[styles.pill, state.filters.originMode === "exact_town" && styles.pillSelected]}
          onPress={() => setOriginMode("exact_town")}
        >
          <Text
            style={[
              styles.pillText,
              state.filters.originMode === "exact_town" && styles.pillTextSelected,
            ]}
          >
            Exact Town{state.selectedOrigin ? ` (${state.selectedOrigin.name})` : ""}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.pill, state.filters.originMode === "all_gujarat" && styles.pillSelected]}
          onPress={() => setOriginMode("all_gujarat")}
        >
          <Text
            style={[
              styles.pillText,
              state.filters.originMode === "all_gujarat" && styles.pillTextSelected,
            ]}
          >
            All Gujarat
          </Text>
        </Pressable>
      </View>

      <Text style={styles.sectionLabel}>San Antonio Radius (max 25 mi)</Text>
      <View style={styles.pillsRow}>
        {DISCOVERY_RADIUS_OPTIONS_MILES.map((miles) => {
          const selected = state.filters.radiusMiles === miles;
          return (
            <Pressable
              key={miles}
              style={[styles.pill, selected && styles.pillSelected]}
              onPress={() => setRadius(miles)}
            >
              <Text style={[styles.pillText, selected && styles.pillTextSelected]}>{miles} mi</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.sectionLabel}>Age Bracket</Text>
      <View style={styles.pillsRow}>
        {AGE_BRACKETS.map((bracket) => {
          const selected = state.filters.ageBrackets.includes(bracket);
          return (
            <Pressable
              key={bracket}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
              style={[styles.pill, selected && styles.pillSelected]}
              onPress={() => toggleAgeBracket(bracket)}
            >
              <Text style={[styles.pillText, selected && styles.pillTextSelected]}>
                {AGE_BRACKET_LABELS[bracket]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.sectionLabel}>Life Stage</Text>
      <View style={styles.pillsRow}>
        {LIFE_STAGES.map((stage) => {
          const selected = state.filters.lifeStages.includes(stage);
          return (
            <Pressable
              key={stage}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
              style={[styles.pill, selected && styles.pillSelected]}
              onPress={() => toggleLifeStage(stage)}
            >
              <Text style={[styles.pillText, selected && styles.pillTextSelected]}>
                {LIFE_STAGE_LABELS[stage]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SheetScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 10,
  },
  resetButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceAlt,
  },
  resetButtonText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.primary,
  },
  sectionLabel: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.inkTertiary,
  },
  pillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceAlt,
  },
  pillSelected: {
    backgroundColor: COLORS.primary,
  },
  pillText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.ink,
  },
  pillTextSelected: {
    color: COLORS.white,
  },
});
