import { Ionicons } from "@expo/vector-icons";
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
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { getMapboxPublicToken } from "@/lib/mapbox";
import { useAppFlow } from "@/state/AppFlowContext";

type SpotLocationState = {
  coords: LatLng;
  source: "gps" | "address";
  label: string;
};

type MapboxGeocodeFeature = {
  place_name?: string;
  center?: [number, number];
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
  const [locationFeedback, setLocationFeedback] = useState<string | null>(null);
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
    setLocationFeedback(null);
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
      setSpotLocation({
        coords: nextCoords,
        source: "gps",
        label: `Current GPS (${nextCoords.lat.toFixed(4)}, ${nextCoords.lng.toFixed(4)})`,
      });
      setLocationFeedback("Spot coordinates captured from your current GPS.");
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
    const trimmedName = name.trim();
    const queryText = trimmedAddress || trimmedName;
    if (!queryText || isLocating) {
      setErrorMessage("Enter a street address or spot name first to look up its location.");
      return;
    }
    const token = getMapboxPublicToken();
    if (!token) {
      setErrorMessage("Address lookup is unavailable; use Current GPS at the venue instead.");
      return;
    }

    const reqId = ++locationReqIdRef.current;
    const usedNameFallback = trimmedAddress.length === 0;
    setSpotLocation(null);
    setErrorMessage(null);
    setLocationFeedback(null);
    setIsLocating(true);
    try {
      const url = new URL(
        `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(queryText)}.json`,
      );
      url.searchParams.set("access_token", token);
      url.searchParams.set("limit", "1");
      url.searchParams.set("country", "us");
      url.searchParams.set("bbox", "-98.9,29.15,-98.0,29.9");
      url.searchParams.set("proximity", "-98.4936,29.4241");

      const res = await fetch(url.toString());
      if (reqId !== locationReqIdRef.current) return;
      if (!res.ok) {
        throw new Error("Address lookup failed.");
      }
      const body = (await res.json()) as { features?: MapboxGeocodeFeature[] };
      if (reqId !== locationReqIdRef.current) return;
      const top = body.features?.[0];
      const center = top?.center;
      if (!top || !center || center.length < 2) {
        setErrorMessage("No matching San Antonio address found. Try a fuller street address.");
        return;
      }
      const nextCoords = { lat: center[1], lng: center[0] };
      if (!isPointInGreaterSanAntonio(nextCoords)) {
        setErrorMessage("That address is outside Greater San Antonio.");
        return;
      }
      if (top.place_name && usedNameFallback) {
        setAddressLine(top.place_name.split(",").slice(0, 2).join(",").trim().slice(0, 120));
      }
      const matchedLabel =
        top.place_name ?? `${nextCoords.lat.toFixed(4)}, ${nextCoords.lng.toFixed(4)}`;
      setSpotLocation({
        coords: nextCoords,
        source: "address",
        label: usedNameFallback && trimmedName ? `${trimmedName} — ${matchedLabel}` : matchedLabel,
      });
      setLocationFeedback("Spot coordinates matched from San Antonio address.");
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
        <TextInput
          style={styles.input}
          placeholder="e.g. 8420 Wurzbach Rd, San Antonio"
          placeholderTextColor="#94A3B8"
          maxLength={120}
          value={addressLine}
          onChangeText={(next) => {
            locationReqIdRef.current += 1;
            setIsLocating(false);
            setAddressLine(next);
            setSpotLocation(null);
            setLocationFeedback(null);
          }}
        />
        <View style={styles.locationActionsRow}>
          <Pressable
            style={styles.locationActionBtn}
            onPress={() => void handleLookupAddress()}
            disabled={isLocating}
          >
            <Ionicons name="search-outline" size={14} color="#0F766E" />
            <Text style={styles.locationActionText}>Find Address</Text>
          </Pressable>
          <Pressable
            style={styles.locationActionBtn}
            onPress={() => void handleCaptureSpotGps()}
            disabled={isLocating}
          >
            <Ionicons name="locate-outline" size={14} color="#0F766E" />
            <Text style={styles.locationActionText}>Use Current GPS</Text>
          </Pressable>
        </View>
        {isLocating ? (
          <View style={styles.locatingRow}>
            <ActivityIndicator size="small" color="#0F766E" />
            <Text style={styles.locatingText}>Resolving San Antonio spot location...</Text>
          </View>
        ) : null}
        {spotLocation ? (
          <Text style={styles.locationSuccessText}>
            Pin set: {spotLocation.label} ({locationFeedback})
          </Text>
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
    borderColor: "#99F6E4",
    backgroundColor: "#F0FDFA",
    paddingVertical: 9,
  },
  locationActionText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0F766E",
  },
  locatingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 2,
  },
  locatingText: {
    fontSize: 12,
    color: "#0F766E",
    fontWeight: "600",
  },
  locationSuccessText: {
    fontSize: 12,
    color: "#0F766E",
    fontWeight: "600",
  },
  locationHintText: {
    fontSize: 12,
    color: "#64748B",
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
