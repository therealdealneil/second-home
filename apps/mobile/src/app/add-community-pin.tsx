import { Ionicons } from "@expo/vector-icons";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import {
  COMMUNITY_PIN_CATEGORIES,
  COMMUNITY_PIN_CATEGORY_META,
  COMMUNITY_PIN_NOTES_MAX,
  CreateCommunityPinPayloadSchema,
  SAN_ANTONIO_NEIGHBORHOODS,
  isPointInGreaterSanAntonio,
  validateCommunityPinNotes,
  type CommunityPinCategory,
  type LatLng,
} from "@second-home/shared";
import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { useMemo, useRef, useState, type ComponentProps } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import { AppBottomSheet } from "@/components/AppBottomSheet";
import { SheetHeader } from "@/components/SheetHeader";
import { SheetScrollView } from "@/components/SheetScrollView";
import { dismissOrReturnHome } from "@/lib/navigation";
import { useAppFlow } from "@/state/AppFlowContext";
import { COLORS } from "@/theme/tokens";

type SpotLocationState = {
  coords: LatLng;
  source: "gps" | "address";
  label: string;
};

export default function AddCommunityPinSheet() {
  const router = useRouter();
  const { state, accountStatus, addCommunityPin } = useAppFlow();

  const [name, setName] = useState("");
  const [category, setCategory] = useState<CommunityPinCategory>("grocery");
  const [selectedNeighborhood, setSelectedNeighborhood] = useState(
    state.confirmedNeighborhood?.label ?? "Medical Center",
  );
  const [addressLine, setAddressLine] = useState("");
  const [spotLocation, setSpotLocation] = useState<SpotLocationState | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const locationReqIdRef = useRef(0);

  const notesValidation = useMemo(() => {
    if (!notes.trim()) return null;
    return validateCommunityPinNotes(notes);
  }, [notes]);

  const isActiveAccount = accountStatus === "active";

  async function handleCaptureSpotGps() {
    if (isLocating) return;
    const reqId = ++locationReqIdRef.current;
    setSpotLocation(null);
    setErrorMessage(null);
    setIsLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (reqId !== locationReqIdRef.current) return;
      if (perm.status !== "granted") {
        setErrorMessage("Location permission is required to capture your current spot.");
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (reqId !== locationReqIdRef.current) return;
      if (pos.mocked) {
        setErrorMessage("Mock GPS locations cannot be used to pin community spots.");
        return;
      }
      const nextCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      if (!isPointInGreaterSanAntonio(nextCoords)) {
        setErrorMessage("Your current GPS location is outside Greater San Antonio.");
        return;
      }
      setAddressLine("");
      setSpotLocation({
        coords: nextCoords,
        source: "gps",
        label: "Location verified via GPS",
      });
    } catch {
      if (reqId === locationReqIdRef.current) {
        setErrorMessage("Unable to read your current GPS location.");
      }
    } finally {
      if (reqId === locationReqIdRef.current) {
        setIsLocating(false);
      }
    }
  }

  async function handleLookupAddress() {
    const trimmedAddress = addressLine.trim();
    if (!trimmedAddress || isLocating) {
      setErrorMessage("Enter a San Antonio street address first to look up its location.");
      return;
    }

    const reqId = ++locationReqIdRef.current;
    setSpotLocation(null);
    setErrorMessage(null);
    setIsLocating(true);
    try {
      const results = await Location.geocodeAsync(`${trimmedAddress}, San Antonio, TX`);
      if (reqId !== locationReqIdRef.current) return;
      const top = results[0];
      if (!top) {
        setErrorMessage("No matching San Antonio address found. Try a fuller street address.");
        return;
      }
      const nextCoords = { lat: top.latitude, lng: top.longitude };
      if (!isPointInGreaterSanAntonio(nextCoords)) {
        setErrorMessage("That address is outside Greater San Antonio.");
        return;
      }
      setSpotLocation({
        coords: nextCoords,
        source: "address",
        label: "Address matched on map",
      });
    } catch {
      if (reqId === locationReqIdRef.current) {
        setErrorMessage("Unable to look up that address right now. Try Current GPS at the venue.");
      }
    } finally {
      if (reqId === locationReqIdRef.current) {
        setIsLocating(false);
      }
    }
  }

  async function handleSubmit() {
    if (!isActiveAccount || isSubmitting || isLocating) return;
    setErrorMessage(null);

    if (!spotLocation) {
      setErrorMessage(
        "Capture the spot's exact location using Current GPS or Find Address on Map before publishing.",
      );
      return;
    }

    if (!isPointInGreaterSanAntonio(spotLocation.coords)) {
      setErrorMessage("Spot location must be inside Greater San Antonio.");
      return;
    }

    const parsed = CreateCommunityPinPayloadSchema.safeParse({
      name,
      category,
      neighborhoodName: selectedNeighborhood,
      addressLine: addressLine.trim() || undefined,
      notes,
      lat: spotLocation.coords.lat,
      lng: spotLocation.coords.lng,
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
    <AppBottomSheet snapPoints={["78%", "95%"]}>
      <SheetScrollView
        contentContainerStyle={styles.container}
        bottomPadding={20}
        keyboardShouldPersistTaps="handled"
      >
        <SheetHeader
          eyebrow="TASTE OF HOME"
          title="Pin a Trusted Local Spot"
          closeLabel="Close add spot form"
          closeDisabled={isSubmitting}
          onClose={() => dismissOrReturnHome(router)}
        />

        {!isActiveAccount ? (
          <View style={styles.warningCard}>
            <Ionicons name="shield-outline" size={20} color={COLORS.amberDark} />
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
          <BottomSheetTextInput
            style={styles.input}
            placeholder="e.g. Wurzbach Indian Grocery & Farsan"
            placeholderTextColor={COLORS.placeholder}
            maxLength={80}
            value={name}
            onChangeText={setName}
          />
        </View>

        <View style={styles.fieldGroup}>
          <Text style={styles.label}>San Antonio Neighborhood</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.areaRow}
          >
            {SAN_ANTONIO_NEIGHBORHOODS.map((area) => {
              const isSelected = selectedNeighborhood === area.name;
              return (
                <Pressable
                  key={area.name}
                  style={[styles.areaPill, isSelected && styles.areaPillActive]}
                  onPress={() => setSelectedNeighborhood(area.name)}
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
          <Text style={styles.label}>Public Venue Street Address (No home addresses)</Text>
          <BottomSheetTextInput
            style={styles.input}
            placeholder="e.g. 8420 Wurzbach Rd, San Antonio"
            placeholderTextColor={COLORS.placeholder}
            maxLength={120}
            value={addressLine}
            onChangeText={(next) => {
              locationReqIdRef.current += 1;
              setIsLocating(false);
              setAddressLine(next);
              setSpotLocation(null);
            }}
          />
          <View style={styles.locationActionsRow}>
            <Pressable
              style={styles.locationActionBtn}
              onPress={() => void handleLookupAddress()}
              disabled={isLocating}
            >
              <Ionicons name="search-outline" size={14} color={COLORS.secondary} />
              <Text style={styles.locationActionText}>Find Address</Text>
            </Pressable>
            <Pressable
              style={styles.locationActionBtn}
              onPress={() => void handleCaptureSpotGps()}
              disabled={isLocating}
            >
              <Ionicons name="locate-outline" size={14} color={COLORS.secondary} />
              <Text style={styles.locationActionText}>Use Current GPS</Text>
            </Pressable>
          </View>
          {isLocating ? (
            <View style={styles.locatingRow}>
              <ActivityIndicator size="small" color={COLORS.secondary} />
              <Text style={styles.locatingText}>Resolving San Antonio spot location...</Text>
            </View>
          ) : null}
          {spotLocation ? (
            <View style={styles.locationSuccessRow}>
              <Ionicons name="checkmark-circle" size={14} color={COLORS.secondary} />
              <Text style={styles.locationSuccessText}>{spotLocation.label}</Text>
            </View>
          ) : (
            <Text style={styles.locationHintText}>
              Tap Find Address or Use Current GPS at the venue to set the exact map pin.
            </Text>
          )}
        </View>

        <View style={styles.fieldGroup}>
          <View style={styles.labelRow}>
            <Text style={styles.label}>Neighbor Tip</Text>
            <Text style={styles.charCount}>
              {notes.trim().length}/{COMMUNITY_PIN_NOTES_MAX}
            </Text>
          </View>
          <BottomSheetTextInput
            style={[styles.input, styles.textArea]}
            placeholder="What makes this spot helpful for Gujarati families? (no links or phone numbers)"
            placeholderTextColor={COLORS.placeholder}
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
          style={[
            styles.submitBtn,
            (!isActiveAccount || isSubmitting || isLocating || !spotLocation) &&
              styles.submitBtnDisabled,
          ]}
          onPress={() => void handleSubmit()}
          disabled={!isActiveAccount || isSubmitting || isLocating || !spotLocation}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.submitBtnText}>Publish Community Spot</Text>
          )}
        </Pressable>
      </SheetScrollView>
    </AppBottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 14,
  },
  warningCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    backgroundColor: COLORS.amberBg,
    padding: 12,
  },
  warningText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.amberDark,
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
    color: COLORS.inkSecondary,
  },
  charCount: {
    fontSize: 11,
    color: COLORS.subtle,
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
    borderColor: COLORS.borderStrong,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  categoryPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.inkTertiary,
  },
  categoryPillTextActive: {
    color: "#FFFFFF",
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.ink,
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
    borderColor: COLORS.borderStrong,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  areaPillActive: {
    backgroundColor: COLORS.ink,
    borderColor: COLORS.ink,
  },
  areaPillText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.inkTertiary,
  },
  areaPillTextActive: {
    color: "#FFFFFF",
  },
  locationActionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
  locationActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.secondaryBorder,
    backgroundColor: COLORS.secondaryBg,
    paddingVertical: 9,
  },
  locationActionText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.secondary,
  },
  locatingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 2,
  },
  locatingText: {
    fontSize: 12,
    color: COLORS.secondary,
    fontWeight: "600",
  },
  locationSuccessRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  locationSuccessText: {
    fontSize: 12,
    color: COLORS.secondary,
    fontWeight: "600",
  },
  locationHintText: {
    fontSize: 12,
    color: COLORS.subtle,
  },
  validationWarn: {
    fontSize: 12,
    color: COLORS.amber,
    fontWeight: "600",
  },
  errorText: {
    fontSize: 13,
    color: COLORS.danger,
    fontWeight: "600",
  },
  submitBtn: {
    marginTop: 4,
    borderRadius: 14,
    backgroundColor: COLORS.secondary,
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
