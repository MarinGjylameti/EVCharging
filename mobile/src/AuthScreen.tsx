import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View, type ScrollView } from "react-native";
import type { Language, AuthResult } from "../../contracts/account";
import { request } from "./api";
import { waitForMobileApi } from "./wait-for-api";
import { messages, errorText } from "./i18n";
import { Brand, Field, Button, Card, Chip, Notice, Screen, useUI, themedStyles } from "./ui";
import { PrivacyLinks } from "./PrivacyLinks";

export function AuthScreen({ language, setLanguage, onAuthenticated, onOpenWorkspace }: {
  language: Language; setLanguage: (value: Language) => void; onAuthenticated: (result: AuthResult) => Promise<void>; onOpenWorkspace?: () => void;
}) {
  const { styles, colors, scheme } = useUI();
  const entry = entryStyles[scheme];
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [confirmation, setConfirmation] = useState("");
  const [firstName, setFirstName] = useState(""), [lastName, setLastName] = useState(""), [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false), [warming, setWarming] = useState(false), [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const subscription = Keyboard.addListener("keyboardDidShow", () => {
      const focused = TextInput.State.currentlyFocusedInput();
      if (focused) scroll.current?.scrollResponderScrollNativeHandleToKeyboard(focused, 32, true);
    });
    return () => subscription.remove();
  }, []);
  const t = messages[language];
  const sq = language === "sq";
  async function submit() {
    if (pending.current) return;
    const controller = new AbortController(); pending.current = controller;
    setBusy(true); setError(""); setWarming(false);
    try {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error("invalid_email");
      if (!password || (register && password.length < 12)) throw new Error("invalid_password");
      if (register && (!firstName.trim() || !lastName.trim())) throw new Error("invalid_name");
      if (register && password !== confirmation) throw new Error("passwordMismatch");
      if (!await waitForMobileApi(controller.signal, () => setWarming(true))) throw new Error("service_unavailable");
      setWarming(false);
      const result = await request<AuthResult>(register ? "/auth/register" : "/auth/login", null, "POST",
        register ? { email: email.trim(), password, firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim(), language } : { email: email.trim(), password }, controller.signal);
      if (!controller.signal.aborted) await onAuthenticated(result);
      setPassword(""); setConfirmation("");
    } catch (failure) { if (!controller.signal.aborted) setError(errorText(failure, language)); }
    finally { if (pending.current === controller) { pending.current = null; setBusy(false); setWarming(false); } }
  }
  return <Screen language={language} scrollRef={scroll}>
    <View style={[styles.row, entry.header]}>
      <Brand/>
      <View style={styles.wrap} accessibilityLabel={t.selectedLanguage}>{(["sq", "en"] as const).map(value => <Chip key={value} title={value === "sq" ? "Shqip" : "English"} selected={language === value} disabled={busy} onPress={() => { setLanguage(value); setError(""); }}/>)}</View>
    </View>
    {!register && <View style={styles.hero}>
      <View accessible={false} pointerEvents="none" style={entry.outerRing}/>
      <View accessible={false} pointerEvents="none" style={entry.innerRing}/>
      <View style={entry.heroCopy}>
        <Text accessibilityRole="header" style={styles.heroTitle}>{sq ? "Kariko në Shqipëri" : "Charge in Albania"}</Text>
        <Text style={styles.heroBody}>{sq ? "Gjej pika karikimi, kontrollo lidhësit dhe ndiq seancën." : "Find charging stations, check connectors and follow your session."}</Text>
      </View>
    </View>}
    <Card>
      {register && <Text accessibilityRole="header" style={styles.title}>{t.create}</Text>}
      <View accessibilityRole="tablist" style={entry.segments}>
        {[false, true].map(create => <Pressable key={String(create)} accessibilityRole="tab" accessibilityLabel={create ? t.register : t.signIn}
          accessibilityState={{ selected: register === create, disabled: busy }} disabled={busy}
          onPress={() => { if (register !== create) { setRegister(create); setPassword(""); setConfirmation(""); setError(""); } }}
          style={[entry.segment, register === create && entry.segmentSelected]}>
          <Text style={[entry.segmentLabel, register === create && { color: colors.onStrong }]}>{create ? t.register : t.signIn}</Text>
        </Pressable>)}
      </View>
      {register && <><Field label={t.firstName} value={firstName} onChangeText={setFirstName} autoComplete="given-name" maxLength={80} editable={!busy}/><Field label={t.lastName} value={lastName} onChangeText={setLastName} autoComplete="family-name" maxLength={80} editable={!busy}/></>}
      <Field label={t.email} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" maxLength={254} editable={!busy}/>
      {register && <Field label={t.phone} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="+355691234567" maxLength={32} editable={!busy}/>}
      <Field label={t.password} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete={register ? "new-password" : "current-password"} maxLength={128} editable={!busy}/>
      {register && <><Field label={t.confirmPassword} value={confirmation} onChangeText={setConfirmation} secureTextEntry autoComplete="new-password" maxLength={128} editable={!busy}/><Text style={styles.body}>{t.passwordHint}</Text></>}
      <Notice text={error}/>{warming && <Text accessibilityLiveRegion="polite" style={styles.body}>{t.warming}</Text>}
      <Button title={busy ? t.loading : register ? t.create : t.signIn} disabled={busy} onPress={() => void submit()}/>
    </Card>
    {onOpenWorkspace && !register && <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
      style={({ pressed }) => [entry.card, (pressed || busy) && { opacity: .65 }]}
      onPress={() => { setPassword(""); setConfirmation(""); setError(""); onOpenWorkspace(); }}>
      <View style={entry.copy}>
        <Text style={styles.label}>{sq ? "Paneli i plotë" : "Full workspace"}</Text>
        <Text style={styles.body}>{sq ? "Për drejtuesit dhe administratorët" : "For drivers and administrators"}</Text>
      </View>
      <Text accessible={false} style={entry.arrow}>›</Text>
    </Pressable>}
    <PrivacyLinks language={language}/>
  </Screen>;
}

const entryStyles = themedStyles(colors => StyleSheet.create({
  header: { flexWrap: "wrap", rowGap: 8 },
  heroCopy: { minHeight: 100, justifyContent: "center", gap: 8, maxWidth: 315 },
  outerRing: { position: "absolute", width: 200, height: 200, borderRadius: 100, borderWidth: 18, borderColor: "#d8f39d23", right: -70, top: -55 },
  innerRing: { position: "absolute", width: 138, height: 138, borderRadius: 69, borderWidth: 1, borderColor: "#d8f39d7a", right: -40, top: -24 },
  segments: { flexDirection: "row", padding: 4, gap: 4, borderRadius: 13, backgroundColor: colors.soft },
  segment: { flex: 1, minHeight: 44, borderRadius: 10, padding: 9, alignItems: "center", justifyContent: "center" },
  segmentSelected: { backgroundColor: colors.forest },
  segmentLabel: { fontSize: 14, fontWeight: "700", textAlign: "center", color: colors.text },
  card: { flexDirection: "row", alignItems: "center", minHeight: 56, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 12 },
  copy: { flex: 1 },
  arrow: { color: colors.green, fontSize: 26 },
}));
