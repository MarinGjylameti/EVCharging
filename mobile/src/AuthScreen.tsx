import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, View, type TextInput, type TextInputProps } from "react-native";
import type { Language, AuthResult } from "../../contracts/account";
import { request } from "./api";
import { waitForMobileApi } from "./wait-for-api";
import { messages, errorText } from "./i18n";
import { Brand, Field, Button, Card, Notice, Screen, useUI, themedStyles } from "./ui";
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
    consent: sq ? "Pranoj politikën e privatësisë" : "I accept the privacy policy",
    readPolicy: sq ? "Lexo politikën e privatësisë" : "Read the privacy policy",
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
    setRegister(create); setPassword(""); setConfirmation(""); setError("");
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
    <View style={entry.header}>
      <Brand/>
      <View accessibilityRole="radiogroup" accessibilityLabel={copy.languages} style={entry.languages}>
        {(["sq", "en"] as const).map(value => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={value === "sq" ? "Shqip" : "English"}
          accessibilityState={{ checked: language === value, disabled: busy }} disabled={busy}
          onPress={() => { if (language !== value) { setLanguage(value); setError(""); } }}
          style={({ pressed }) => [entry.language, language === value && entry.languageSelected, (pressed || busy) && { opacity: .6 }]}>
          <Text style={[entry.languageText, language === value && entry.selectedText]}>{value.toUpperCase()}</Text>
        </Pressable>)}
      </View>
    </View>
    <View style={entry.intro}>
      <Text accessibilityRole="header" style={styles.title}>{register ? t.create : t.signIn}</Text>
      <Text style={styles.body}>{register ? copy.registerIntro : copy.loginIntro}</Text>
    </View>
    <View accessibilityRole="tablist" style={entry.segments}>
      {[false, true].map(create => <Pressable key={String(create)} accessibilityRole="tab" accessibilityLabel={create ? t.register : t.signIn}
        accessibilityState={{ selected: register === create, disabled: busy }} disabled={busy} onPress={() => switchMode(create)}
        style={({ pressed }) => [entry.segment, register === create && entry.segmentSelected, pressed && { opacity: .7 }]}>
        <Text numberOfLines={1} style={[entry.segmentLabel, register === create && entry.selectedText]}>{create ? t.register : t.signIn}</Text>
      </Pressable>)}
    </View>
    <Card>
      {register && <>
        <Field label={t.firstName} value={firstName} onChangeText={setFirstName} autoComplete="given-name" textContentType="givenName" maxLength={80} editable={!busy} {...chain("firstName")}/>
        <Field label={t.lastName} value={lastName} onChangeText={setLastName} autoComplete="family-name" textContentType="familyName" maxLength={80} editable={!busy} {...chain("lastName")}/>
      </>}
      <Field label={t.email} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType={register ? "emailAddress" : "username"} maxLength={254} editable={!busy} {...chain("email")}/>
      {register && <Field label={t.phone} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" placeholder="+355691234567" maxLength={32} editable={!busy} {...chain("phone")}/>}
      <Field label={t.password} value={password} onChangeText={setPassword} secureTextEntry autoComplete={register ? "new-password" : "current-password"} textContentType={register ? "newPassword" : "password"} maxLength={128} editable={!busy} {...chain("password")}/>
      {register && <>
        <Field label={t.confirmPassword} value={confirmation} onChangeText={setConfirmation} secureTextEntry autoComplete="new-password" textContentType="newPassword" maxLength={128} editable={!busy} {...chain("confirmation")}/>
        <Text style={entry.hint}>{t.passwordHint}</Text>
        <View style={entry.consent}>
          <Pressable accessibilityRole="checkbox" accessibilityLabel={copy.consent} accessibilityState={{ checked: accepted, disabled: busy || !policy.url }}
            disabled={busy || !policy.url} onPress={() => { setAccepted(value => !value); setError(""); }}
            style={({ pressed }) => [entry.check, (pressed || busy || !policy.url) && { opacity: .6 }]}>
            <View style={[entry.box, accepted && entry.boxChecked]}>{accepted && <Text accessible={false} style={entry.tick}>✓</Text>}</View>
            <Text style={entry.consentText}>{copy.consent}</Text>
          </Pressable>
          {policy.url ? <Pressable accessibilityRole="link" accessibilityLabel={copy.readPolicy} onPress={() => void policy.open()}
            style={({ pressed }) => [entry.link, pressed && { opacity: .6 }]}>
            <Text style={entry.linkText}>{copy.readPolicy} ↗</Text>
          </Pressable> : <Notice text={copy.privacy_unavailable}/>}
          <Notice text={policy.error}/>
        </View>
      </>}
      <Notice text={error}/>
      {warming && <Text accessibilityLiveRegion="polite" style={styles.body}>{t.warming}</Text>}
      <Button title={busy ? t.loading : register ? t.create : t.signIn} disabled={busy} onPress={() => void submit()}/>
    </Card>
    {!register && <PrivacyLinks language={language} subtle/>}
  </Screen>;
}

const entryStyles = themedStyles(colors => StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  languages: { flexDirection: "row", padding: 2, gap: 2, borderRadius: 12, backgroundColor: colors.soft },
  language: { minWidth: 44, minHeight: 44, paddingHorizontal: 10, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  languageSelected: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  languageText: { fontSize: 13, fontWeight: "600", color: colors.muted },
  selectedText: { color: colors.text },
  intro: { gap: 4, marginTop: 12 },
  segments: { flexDirection: "row", padding: 4, gap: 4, borderRadius: 12, backgroundColor: colors.soft },
  segment: { flex: 1, minHeight: 44, borderRadius: 9, paddingHorizontal: 8, alignItems: "center", justifyContent: "center" },
  segmentSelected: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  segmentLabel: { fontSize: 15, fontWeight: "600", color: colors.muted },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted, marginTop: -4 },
  consent: { gap: 4 },
  check: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.muted, alignItems: "center", justifyContent: "center" },
  boxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  tick: { color: colors.onPrimary, fontSize: 15, fontWeight: "700", lineHeight: 18 },
  consentText: { flex: 1, fontSize: 15, lineHeight: 21, color: colors.text },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start", paddingLeft: 36, paddingRight: 8 },
  linkText: { fontSize: 15, fontWeight: "600", color: colors.green, textDecorationLine: "underline" },
}));
