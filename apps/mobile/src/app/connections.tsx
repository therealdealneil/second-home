import { useLocalSearchParams } from "expo-router";
import {
  ConnectionsHubSheet,
  type ConnectionsHubTab,
} from "@/components/connections/ConnectionsHubSheet";

function parseTabParam(raw: string | string[] | undefined): ConnectionsHubTab | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === "connected" || value === "requests" || value === "sent") {
    return value;
  }
  return undefined;
}

export default function ConnectionsRoute() {
  const params = useLocalSearchParams<{ tab?: string | string[] }>();
  return <ConnectionsHubSheet initialTab={parseTabParam(params.tab)} />;
}
