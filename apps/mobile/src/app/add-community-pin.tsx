import { Ionicons } from "@expo/vector-icons";
import {
  COMMUNITY_PIN_CATEGORIES,
  COMMUNITY_PIN_CATEGORY_META,
  COMMUNITY_PIN_NOTES_MAX,
  CreateCommunityPinPayloadSchema,
  SAN_ANTONIO_DEFAULT_CENTER,
  SAN_ANTONIO_NEIGHBORHOODS,
  isPointInGreaterSanAntonio,
  validateCommunityPinNotes,
  type CommunityPinCategory,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useMemo, useState, type ComponentProps } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAppFlow } from "@/state/AppFlowContext";

export default function AddCommunityPinSheet() {
  const router = useRouter();
  const { state, accountStatus, addCommunityPin } = useAppFlow();

  const defaultCoords = state.confirmedNeighborhood?.fuzzedCenter ?? SAN_ANTONIO_DEFAULT_CENTER;
  const defaultNeighborhood = state.confirmedNeighborhood?.label ?? "Medical Center";

  const [name, setName] = useState("");
  const [category, setCategory] = useState<CommunityPinCategory>("grocery");
  const [selectedNeighborhood, setSelectedNeighborhood] = useState(defaultNeighborhood);
  const [coords, setCoords] = useState(defaultCoords);
  const [addressLine, setAddressLine] = useState("");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const notesValidation = useMemo(() => {
    if (!notes.trim()) return null;
    return validateCommunityPinNotes(notes);
  }, [notes]);

  const isActiveAccount = accountStatus === "active";

  async function handleSubmit() {
    if (!isActiveAccount || isSubmitting) return;
    setErrorMessage(null);

    if (!isPointInGreaterSanAntonio(coords)) {
      setErrorMessage("Selected location must be inside Greater San Antonio.");
      return;
    }

    const parsed = CreateCommunityPinPayloadSchema.safeParse({
      name,
      category,
      neighborhoodName: selectedNeighborhood,
      addressLine: addressLine.trim() || undefined,
      notes,
      lat: coords.lat,
      lng: coords.lng,
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "Please complete all required fields.");
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await addCommunityPin(parsed.data);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace({ pathname: "/community-pin/[id]", params: { id: created.id } });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to pin community spot.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.eyebrow}>TASTE OF HOME</Text>
          <Text style={styles.title}>Pin a Trusted Local Spot</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close add spot form"
          onPress={() => router.back()}
          style={styles.iconCloseBtn}
        >
          <Ionicons name="close" size={20} color="#475569" />
        </Pressable>
      </View>

      {!isActiveAccount ? (
        <View style={styles.warningCard}>
          <Ionicons name="shield-outline" size={20} color="#92400E" />
          <Text style={styles.warningText}>
            An active, phone-verified San Antonio account is required to pin community spots.
          </Text>
        </View>
      ) : null}

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Category</Text>
        <View style={styles.pillWrap}>
          {COMMUNITY_PIN_CATEGORIES.map((cat) => {
            const meta = COMMUNITY_PIN_CATEGORY_META[cat];
            const isSelected = category === cat;
            return (
              <Pressable
                key={cat}
                style={[
                  styles.categoryPill,
                  isSelected && { backgroundColor: meta.color, borderColor: meta.color },
                ]}
                onPress={() => setCategory(cat)}
              >
                <Ionicons
                  name={meta.ionicon as ComponentProps<typeof Ionicons>["name"]}
                  size={14}
                  color={isSelected ? "#FFFFFF" : meta.color}
                />
                <Text
                  style={[styles.categoryPillText, isSelected && styles.categoryPillTextActive]}
                >
                  {meta.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Spot Name</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Wurzbach Indian Grocery & Farsan"
          placeholderTextColor="#94A3B8"
          maxLength={80}
          value={name}
          onChangeText={setName}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>San Antonio Area</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.areaRow}
        >
          {state.confirmedNeighborhood ? (
            <Pressable
              style={[
                styles.areaPill,
                selectedNeighborhood === state.confirmedNeighborhood.label && styles.areaPillActive,
              ]}
              onPress={() => {
                setSelectedNeighborhood(state.confirmedNeighborhood!.label);
                setCoords(state.confirmedNeighborhood!.fuzzedCenter);
              }}
            >
              <Text
                style={[
                  styles.areaPillText,
                  selectedNeighborhood === state.confirmedNeighborhood.label &&
                    styles.areaPillTextActive,
                ]}
              >
                My Area ({state.confirmedNeighborhood.label})
              </Text>
            </Pressable>
          ) : null}
          {SAN_ANTONIO_NEIGHBORHOODS.map((area) => {
            const isSelected = selectedNeighborhood === area.name;
            return (
              <Pressable
                key={area.name}
                style={[styles.areaPill, isSelected && styles.areaPillActive]}
                onPress={() => {
                  setSelectedNeighborhood(area.name);
                  setCoords({ lat: area.lat, lng: area.lng });
                }}
              >
                <Text style={[styles.areaPillText, isSelected && styles.areaPillTextActive]}>
                  {area.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Street Address or Landmark (Optional)</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. 8420 Wurzbach Rd"
          placeholderTextColor="#94A3B8"
          maxLength={120}
          value={addressLine}
          onChangeText={setAddressLine}
        />
      </View>

      <View style={styles.fieldGroup}>
        <View style={styles.labelRow}>
          <Text style={styles.label}>Neighbor Tip</Text>
          <Text style={styles.charCount}>
            {notes.trim().length}/{COMMUNITY_PIN_NOTES_MAX}
          </Text>
        </View>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="What makes this spot helpful for Gujarati families? (no links or phone numbers)"
          placeholderTextColor="#94A3B8"
          multiline
          maxLength={COMMUNITY_PIN_NOTES_MAX}
          value={notes}
          onChangeText={setNotes}
        />
        {notesValidation && !notesValidation.ok ? (
          <Text style={styles.validationWarn}>{notesValidation.error}</Text>
        ) : null}
      </View>

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

      <Pressable
        style={[styles.submitBtn, (!isActiveAccount || isSubmitting) && styles.submitBtnDisabled]}
        onPress={() => void handleSubmit()}
        disabled={!isActiveAccount || isSubmitting}
      >
        {isSubmitting ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Text style={styles.submitBtnText}>Publish Community Spot</Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 20,
    gap: 14,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    color: "#0F766E",
  },
  title: {
    fontSize: 21,
    fontWeight: "800",
    color: "#0F172A",
    marginTop: 2,
  },
  iconCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  warningCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#FDE68A",
    backgroundColor: "#FFFBEB",
    padding: 12,
  },
  warningText: {
    flex: 1,
    fontSize: 13,
    color: "#92400E",
    fontWeight: "600",
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1E293B",
  },
  charCount: {
    fontSize: 11,
    color: "#64748B",
  },
  pillWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  categoryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  categoryPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#334155",
  },
  categoryPillTextActive: {
    color: "#FFFFFF",
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0F172A",
  },
  textArea: {
    minHeight: 84,
    textAlignVertical: "top",
  },
  areaRow: {
    gap: 8,
  },
  areaPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  areaPillActive: {
    backgroundColor: "#0F172A",
    borderColor: "#0F172A",
  },
  areaPillText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
  },
  areaPillTextActive: {
    color: "#FFFFFF",
  },
  validationWarn: {
    fontSize: 12,
    color: "#B45309",
    fontWeight: "600",
  },
  errorText: {
    fontSize: 13,
    color: "#B91C1C",
    fontWeight: "600",
  },
  submitBtn: {
    marginTop: 4,
    borderRadius: 14,
    backgroundColor: "#0F766E",
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  submitBtnDisabled: {
    opacity: 0.5,
  },
  submitBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
