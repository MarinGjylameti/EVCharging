import { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import type { Language } from "../../contracts/account";
import { storeLinks } from "../config/store-links.cjs";
import { Button, Notice, useUI } from "./ui";

/** Revision of the published privacy page that registration accepts. */
export const privacyPolicyVersion = "47ab986";

export function privacyPolicyUrl() {
  try {
    // Expo replaces these explicit public environment references in the bundle.
    return storeLinks({ EXPO_PUBLIC_PRIVACY_URL: process.env.EXPO_PUBLIC_PRIVACY_URL }).privacy;
  } catch {
    return "";
  }
}

export function usePrivacyPolicy(language: Language) {
  const [error, setError] = useState("");
  const url = privacyPolicyUrl();
  async function open() {
    setError("");
    if (!url) { setError(language === "sq" ? "Politika e privatësisë nuk është e disponueshme tani." : "The privacy policy is not available right now."); return; }
    try { await Linking.openURL(url); }
    catch { setError(language === "sq" ? "Faqja nuk u hap. Kontrollo lidhjen dhe provo përsëri." : "The page could not be opened. Check your connection and try again."); }
  }
  return { url, error, open };
}

export function PrivacyLinks({ language, subtle = false }: { language: Language; subtle?: boolean }) {
  const { styles, colors } = useUI();
  const policy = usePrivacyPolicy(language);
  const title = language === "sq" ? "Politika e privatësisë" : "Privacy policy";
  if (!policy.url) return null;
  return <View style={{ gap: 8 }}>
    {subtle
      ? <Pressable accessibilityRole="link" accessibilityLabel={title} onPress={() => void policy.open()} hitSlop={4}
        style={({ pressed }) => ({ minHeight: 44, alignSelf: "center", justifyContent: "center", paddingHorizontal: 12, opacity: pressed ? .6 : 1 })}>
        <Text style={[styles.body, { fontSize: 13, color: colors.muted, textDecorationLine: "underline" }]}>{title}</Text>
      </Pressable>
      : <Button title={`${title} ↗`} secondary onPress={() => void policy.open()}/>}
    <Notice text={policy.error}/>
  </View>;
}
