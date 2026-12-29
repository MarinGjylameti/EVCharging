import { useState } from "react";
import { Linking, View } from "react-native";
import type { Language } from "../../contracts/account";
import { storeLinks } from "../config/store-links.cjs";
import { Button, Notice } from "./ui";

export function PrivacyLinks({ language }: { language: Language }) {
  const sq = language === "sq";
  const [error, setError] = useState("");
  // Expo replaces these explicit public environment references in the bundle.
  const { privacy } = storeLinks({
    EXPO_PUBLIC_PRIVACY_URL: process.env.EXPO_PUBLIC_PRIVACY_URL,
  });
  async function open(url: string) {
    setError("");
    try { await Linking.openURL(url); }
    catch { setError(sq ? "Faqja nuk u hap. Kontrollo lidhjen dhe provo përsëri." : "The page could not be opened. Check your connection and try again."); }
  }
  if (!privacy) return null;
  return <View style={{ gap: 8 }}>
    <Button title={sq ? "Politika e privatësisë ↗" : "Privacy policy ↗"} secondary onPress={() => void open(privacy)}/>
    <Notice text={error}/>
  </View>;
}
