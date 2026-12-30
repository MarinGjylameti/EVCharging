import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, View, type TextInput, type TextInputProps } from "react-native";
import type { Language, AuthResult } from "../../contracts/account";
import { request } from "./api";
import { waitForMobileApi } from "./wait-for-api";
import { messages, errorText } from "./i18n";
import { Brand, Field, Button, Notice, Screen, useUI, themedStyles } from "./ui";
import { PrivacyLinks, privacyPolicyVersion, usePrivacyPolicy } from "./PrivacyLinks";

type Input = ComponentRef<typeof TextInput>;
type FieldName = "firstName" | "lastName" | "email" | "phone" | "password" | "confirmation";
const loginOrder: FieldName[] = ["email", "password"];
const registerOrder: FieldName[] = ["firstName", "lastName", "email", "phone", "password", "confirmation"];

export function AuthScreen({ language, setLanguage, onAuthenticated }: {
  language: Language; setLanguage: (value: Language) => void; onAuthenticated: (result: AuthResult) => Promise<void>;
}) {
  const { styles, scheme } = useUI();
  const entry = entryStyles[scheme];
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [confirmation, setConfirmation] = useState("");
  const [firstName, setFirstName] = useState(""), [lastName, setLastName] = useState(""), [phone, setPhone] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false), [warming, setWarming] = useState(false), [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const inputs = useRef<Partial<Record<FieldName, Input | null>>>({});
  const policy = usePrivacyPolicy(language);
  useEffect(() => () => pending.current?.abort(), []);
  const t = messages[language];
  const sq = language === "sq";
  const copy = {
    loginIntro: sq ? "Hyr për të gjetur pika dhe për të ndjekur karikimin." : "Sign in to find stations and follow your charging.",
    registerIntro: sq ? "Krijo llogarinë tënde të drejtuesit." : "Create your driver account.",
    languages: sq ? "Gjuha" : "Language",
    consent: sq ? "Kam lexuar dhe pranoj Politikën e Privatësisë." : "I have read and accept the Privacy Policy.",
    consentLead: sq ? "Kam lexuar dhe pranoj" : "I have read and accept the",
    readPolicy: sq ? "Politikën e Privatësisë" : "Privacy Policy",
    privacy_required: sq ? "Prano politikën e privatësisë për të krijuar llogarinë." : "Accept the privacy policy to create your account.",
    privacy_unavailable: sq ? "Politika e privatësisë nuk është e disponueshme, ndaj regjistrimi nuk mund të vazhdojë tani." : "The privacy policy is unavailable, so registration cannot continue right now.",
  };
  const order = register ? registerOrder : loginOrder;
  function chain(name: FieldName): Partial<TextInputProps> & { inputRef: (value: Input | null) => void } {
    const next = order[order.indexOf(name) + 1];
    return {
      inputRef: value => { inputs.current[name] = value; },
      returnKeyType: next ? "next" : "done",
      submitBehavior: next ? "submit" : "blurAndSubmit",
      // Registration ends with the consent checkbox, so Done only closes the keyboard there.
      onSubmitEditing: () => { if (next) inputs.current[next]?.focus(); else if (!register) void submit(); },
    };
  }
  function switchMode(create: boolean) {
    if (register === create) return;
    setRegister(create); setPassword(""); setConfirmation(""); setAccepted(false); setError("");
  }
  async function submit() {
    if (pending.current) return;
    const controller = new AbortController(); pending.current = controller;
    setBusy(true); setError(""); setWarming(false);
    try {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error("invalid_email");
      if (!password || (register && password.length < 12)) throw new Error("invalid_password");
      if (register && (!firstName.trim() || !lastName.trim())) throw new Error("invalid_name");
      if (register && password !== confirmation) throw new Error("passwordMismatch");
      if (register && !policy.url) throw new Error("privacy_unavailable");
      if (register && !accepted) throw new Error("privacy_required");
      if (!await waitForMobileApi(controller.signal, () => setWarming(true))) throw new Error("service_unavailable");
      setWarming(false);
      const result = await request<AuthResult>(register ? "/auth/register" : "/auth/login", null, "POST",
        register
          ? { email: email.trim(), password, firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim(), language, privacyPolicyVersion }
          : { email: email.trim(), password }, controller.signal);
      if (!controller.signal.aborted) await onAuthenticated(result);
      setPassword(""); setConfirmation("");
    } catch (failure) {
      if (controller.signal.aborted) return;
      const code = failure instanceof Error ? failure.message : "";
      setError(code === "privacy_required" || code === "privacy_unavailable" ? copy[code] : errorText(failure, language));
    }
    finally { if (pending.current === controller) { pending.current = null; setBusy(false); setWarming(false); } }
  }
  return <Screen language={language}>
    <View style={[entry.hero, !register && entry.tallHero]}>
      <View accessible={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={[entry.road, { top: 46, left: -40, width: 460, transform: [{ rotate: "-14deg" }] }]}/>
        <View style={[entry.road, { top: 130, left: -60, width: 520, transform: [{ rotate: "9deg" }] }]}/>
        <View style={[entry.road, entry.minor, { top: 20, left: 220, width: 260, transform: [{ rotate: "62deg" }] }]}/>
        <View style={[entry.road, entry.minor, { top: 120, left: 40, width: 220, transform: [{ rotate: "-58deg" }] }]}/>
        {[[78, 250, true], [150, 128, false], [44, 330, false]].map(([top, left, main]) => <View key={`${top}`} style={[entry.pinHalo, { top: top as number, left: left as number }, main ? entry.pinHaloMain : null]}>
          <View style={[entry.pin, main ? entry.pinMain : null]}/>
        </View>)}
      </View>
      <View style={entry.header}>
        <Brand inverse/>
        <View accessibilityRole="radiogroup" accessibilityLabel={copy.languages} style={entry.languages}>
          {(["sq", "en"] as const).map(value => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={value === "sq" ? "Shqip" : "English"}
            accessibilityState={{ checked: language === value, disabled: busy }} disabled={busy}
            onPress={() => { if (language !== value) { setLanguage(value); setError(""); } }}
            style={({ pressed }) => [entry.language, language === value && entry.languageSelected, (pressed || busy) && { opacity: .6 }]}>
            <Text style={[entry.languageText, language === value && entry.selectedLanguage]}>{value.toUpperCase()}</Text>
          </Pressable>)}
        </View>
      </View>
      <View style={entry.intro}>
        <Text accessibilityRole="header" style={entry.title}>{register ? t.create : t.signIn}</Text>
        <Text style={entry.introText}>{register ? copy.registerIntro : copy.loginIntro}</Text>
      </View>
    </View>
    <View style={entry.form}>
      <View accessibilityRole="tablist" style={entry.segments}>
        {[false, true].map(create => <Pressable key={String(create)} accessibilityRole="tab" accessibilityLabel={create ? t.register : t.signIn}
          accessibilityState={{ selected: register === create, disabled: busy }} disabled={busy} onPress={() => switchMode(create)}
          style={({ pressed }) => [entry.segment, register === create && entry.segmentSelected, pressed && { opacity: .7 }]}>
          <Text numberOfLines={1} style={[entry.segmentLabel, register === create && entry.selectedText]}>{create ? t.register : t.signIn}</Text>
        </Pressable>)}
      </View>
      {register && <View style={entry.names}>
        <View style={entry.name}><Field label={t.firstName} value={firstName} onChangeText={setFirstName} autoComplete="given-name" textContentType="givenName" maxLength={80} editable={!busy} {...chain("firstName")}/></View>
        <View style={entry.name}><Field label={t.lastName} value={lastName} onChangeText={setLastName} autoComplete="family-name" textContentType="familyName" maxLength={80} editable={!busy} {...chain("lastName")}/></View>
      </View>}
      <Field label={t.email} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType={register ? "emailAddress" : "username"} maxLength={254} editable={!busy} {...chain("email")}/>
      {register && <Field label={t.phone} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" placeholder="+355691234567" maxLength={32} editable={!busy} {...chain("phone")}/>}
      <Field label={t.password} value={password} onChangeText={setPassword} secureTextEntry autoComplete={register ? "new-password" : "current-password"} textContentType={register ? "newPassword" : "password"} maxLength={128} editable={!busy} {...chain("password")}/>
      {register && <>
        <Field label={t.confirmPassword} value={confirmation} onChangeText={setConfirmation} secureTextEntry autoComplete="new-password" textContentType="newPassword" maxLength={128} editable={!busy} {...chain("confirmation")}/>
        <Text style={entry.hint}>{t.passwordHint}</Text>
        <View style={entry.consent}>
          <View style={entry.consentRow}>
            <Pressable accessibilityRole="checkbox" accessibilityLabel={copy.consent} accessibilityState={{ checked: accepted, disabled: busy || !policy.url }}
            disabled={busy || !policy.url} onPress={() => { setAccepted(value => !value); setError(""); }}
            style={({ pressed }) => [entry.check, (pressed || busy || !policy.url) && { opacity: .6 }]}>
            <View style={[entry.box, accepted && entry.boxChecked]}>{accepted && <Text accessible={false} style={entry.tick}>✓</Text>}</View>
            </Pressable>
            <Text style={entry.consentText}>{policy.url ? <>{copy.consentLead}{" "}<Text accessibilityRole="link" style={entry.linkText} onPress={() => void policy.open()}>{copy.readPolicy}</Text>.</> : copy.consent}</Text>
          </View>
          {!policy.url && <Notice text={copy.privacy_unavailable}/>}
          <Notice text={policy.error}/>
        </View>
      </>}
      <Notice text={error}/>
      {warming && <Text accessibilityLiveRegion="polite" style={styles.body}>{t.warming}</Text>}
      <Button title={busy ? t.loading : register ? t.create : t.signIn} disabled={busy} onPress={() => void submit()}/>
    </View>
    {!register && <PrivacyLinks language={language} subtle/>}
  </Screen>;
}

const entryStyles = themedStyles(colors => StyleSheet.create({
  hero: { backgroundColor: colors.cockpit, borderRadius: 28, padding: 18, paddingBottom: 52, gap: 28, overflow: "hidden" },
  tallHero: { minHeight: 300, justifyContent: "space-between" },
  road: { position: "absolute", height: 10, borderRadius: 5, backgroundColor: colors.cockpitLine },
  minor: { height: 5, opacity: .8 },
  pinHalo: { position: "absolute", width: 26, height: 26, borderRadius: 13, backgroundColor: colors.lime + "1a", alignItems: "center", justifyContent: "center" },
  pinHaloMain: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.lime + "26" },
  pin: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#4fbf86" },
  pinMain: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.lime, borderWidth: 3, borderColor: colors.cockpit },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  languages: { flexDirection: "row", padding: 3, gap: 2, borderRadius: 16, backgroundColor: "#ffffff14" },
  language: { minWidth: 44, minHeight: 40, paddingHorizontal: 10, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  languageSelected: { backgroundColor: colors.lime },
  languageText: { fontSize: 13, fontWeight: "700", color: colors.cockpitMuted },
  selectedLanguage: { color: colors.onLime },
  intro: { gap: 6 },
  title: { fontSize: 32, fontWeight: "700", letterSpacing: -1, color: colors.onCockpit },
  introText: { fontSize: 15, lineHeight: 22, color: colors.cockpitMuted },
  form: { marginTop: -38, marginHorizontal: 6, padding: 18, gap: 14, borderRadius: 26, backgroundColor: colors.surface,
    shadowColor: colors.shadow, shadowOpacity: .12, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
  segments: { flexDirection: "row", padding: 4, gap: 4, borderRadius: 16, backgroundColor: colors.soft },
  segment: { flex: 1, minHeight: 44, borderRadius: 12, paddingHorizontal: 8, alignItems: "center", justifyContent: "center" },
  segmentSelected: { backgroundColor: colors.selection, shadowColor: colors.shadow, shadowOpacity: .08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  segmentLabel: { fontSize: 15, fontWeight: "600", color: colors.muted },
  selectedText: { color: colors.text, fontWeight: "700" },
  names: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  name: { flexGrow: 1, flexBasis: 140 },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted, marginTop: -6 },
  consent: { gap: 4 },
  consentRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  check: { alignItems: "center", justifyContent: "center", width: 44, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: colors.muted, alignItems: "center", justifyContent: "center" },
  boxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  tick: { color: colors.onPrimary, fontSize: 15, fontWeight: "700", lineHeight: 18 },
  consentText: { flex: 1, fontSize: 15, lineHeight: 21, color: colors.text },
  linkText: { fontSize: 15, fontWeight: "600", color: colors.accentText, textDecorationLine: "underline" },
}));