import { useRef, useState, type ComponentRef, type PropsWithChildren } from "react";
import { Modal, Pressable, StyleSheet, Text, View, type TextInput, type TextInputProps } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { User, Language } from "../../contracts/account";
import { request } from "./api";
import { profileDraft, profilePayload } from "./account-inputs";
import { messages, errorText } from "./i18n";
import { Field, Button, Notice, Card, Screen, useUI, themedStyles } from "./ui";

type Draft = ReturnType<typeof profileDraft>;
type Key = keyof Draft;
type Input = ComponentRef<typeof TextInput>;
export type ProfileSection = "profile" | "vehicle";

/** Full-screen native modal so tabs and Android Back cannot silently discard its content. */
export function AccountModal({ title, language, onClose, closeDisabled = false, children }: PropsWithChildren<{
  title: string; language: Language; onClose: () => void; closeDisabled?: boolean;
}>) {
  const { scheme } = useUI();
  const layout = profileStyles[scheme];
  const close = language === "sq" ? "Mbyll" : "Close";
  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <SafeAreaProvider>
      <SafeAreaView edges={["top", "bottom", "left", "right"]} style={layout.modal}>
        <View style={layout.toolbar}>
          <Text accessibilityRole="header" numberOfLines={2} style={layout.toolbarTitle}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={close} accessibilityState={{ disabled: closeDisabled }} disabled={closeDisabled}
            onPress={onClose} hitSlop={4} style={({ pressed }) => [layout.close, (pressed || closeDisabled) && { opacity: .5 }]}>
            <Text style={layout.closeText}>{close}</Text>
          </Pressable>
        </View>
        <Screen language={language}>{children}</Screen>
      </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}

export function ProfileScreen({ user, token, language, section, onUpdate, onClose }: {
  user: User; token: string; language: Language; section: ProfileSection; onUpdate: (value: User) => void; onClose: () => void;
}) {
  const { styles, scheme } = useUI();
  const layout = profileStyles[scheme];
  const t = messages[language];
  const sq = language === "sq";
  const copy = {
    vehicle: sq ? "Automjeti" : "Vehicle", edit: sq ? "Ndrysho" : "Edit", cancel: sq ? "Anulo" : "Cancel", notSet: sq ? "Pa vendosur" : "Not set",
    discardTitle: sq ? "Të hidhen ndryshimet e paruajtura?" : "Discard unsaved changes?",
    discard: sq ? "Hidh ndryshimet" : "Discard changes", keep: sq ? "Vazhdo redaktimin" : "Keep editing",
    loadLatest: sq ? "Ngarko të dhënat e fundit" : "Load latest details",
    reloaded: sq ? "U ngarkuan të dhënat e fundit. Ndryshimet e tua mbetën në formular; kontrolloji dhe ruaj përsëri." : "Latest details loaded. Your edits are kept; review them and save again.",
  };
  // While editing, the draft and its base version stay fixed so polling cannot overwrite them.
  const [base, setBase] = useState<User | null>(null);
  const [draft, setDraft] = useState<Draft>(() => profileDraft(user));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; success?: boolean }>({ text: "" });
  const [conflict, setConflict] = useState(false);
  const [discarding, setDiscarding] = useState<"view" | "close" | null>(null);
  const busyRef = useRef(false);
  const inputs = useRef<Partial<Record<Key, Input | null>>>({});
  const editing = base !== null;
  let validationError = "";
  let payload: ReturnType<typeof profilePayload> | null = null;
  if (base) {
    try { payload = profilePayload(draft, base.version); }
    catch (failure) { validationError = errorText(failure, language); }
  }
  const dirty = !!base && JSON.stringify(draft) !== JSON.stringify(profileDraft(base));
  const canSave = !!payload && dirty && !conflict;
  const fields: [Key, string][] = section === "profile"
    ? [["firstName", t.firstName], ["lastName", t.lastName], ["phone", t.phone]]
    : [["vehicleMake", t.make], ["vehicleModel", t.model], ["batteryType", t.battery], ["batteryCapacityKWh", t.batteryCapacity]];
  const current = profileDraft(user);
  const inputProps = (key: Key, index: number): Partial<TextInputProps> & { inputRef: (value: Input | null) => void } => {
    const next = fields[index + 1]?.[0];
    return {
      inputRef: value => { inputs.current[key] = value; },
      returnKeyType: next ? "next" : "done", submitBehavior: next ? "submit" : "blurAndSubmit",
      onSubmitEditing: () => { if (next) inputs.current[next]?.focus(); },
      ...(key === "phone" ? { keyboardType: "phone-pad", autoComplete: "tel", textContentType: "telephoneNumber", maxLength: 32, placeholder: "+355691234567" } as const
        : key === "batteryCapacityKWh" ? { keyboardType: "decimal-pad", maxLength: 12, placeholder: "77.5" } as const
        : key === "firstName" ? { autoComplete: "given-name", textContentType: "givenName", maxLength: 80 } as const
        : key === "lastName" ? { autoComplete: "family-name", textContentType: "familyName", maxLength: 80 } as const
        : { maxLength: 80 }),
    };
  };
  function startEditing() {
    setBase(user); setDraft(profileDraft(user)); setNotice({ text: "" }); setConflict(false); setDiscarding(null);
  }
  function stopEditing() {
    setBase(null); setDraft(profileDraft(user)); setConflict(false); setDiscarding(null); setNotice({ text: "" });
  }
  function change(key: Key, value: string) {
    setDraft(previous => ({ ...previous, [key]: value }));
    if (notice.success) setNotice({ text: "" });
  }
  function requestClose() {
    if (busyRef.current) return;
    if (dirty) { setDiscarding("close"); return; }
    onClose();
  }
  function cancel() {
    if (busyRef.current) return;
    if (dirty) setDiscarding("view"); else stopEditing();
  }
  function discard() {
    const target = discarding;
    stopEditing();
    if (target === "close") onClose();
  }
  async function guarded(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { await action(); }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function save() {
    if (!canSave) return;
    await guarded(async () => {
      setNotice({ text: "" }); setConflict(false);
      try {
        const result = await request<User>("/me/profile", token, "PATCH", payload);
        onUpdate(result); setBase(null); setDraft(profileDraft(result)); setDiscarding(null);
        setNotice({ text: t.saved, success: true });
      } catch (failure) {
        if (failure instanceof Error && failure.message === "version_conflict") setConflict(true);
        setNotice({ text: errorText(failure, language) });
      }
    });
  }
  async function loadLatest() {
    if (!base) return;
    const original = profileDraft(base);
    await guarded(async () => {
      try {
        const latest = await request<User>("/me", token);
        onUpdate(latest);
        const fresh = profileDraft(latest);
        // Keep only the fields the driver changed; everything else follows the server.
        setDraft(edited => Object.fromEntries((Object.keys(fresh) as Key[]).map(key => [key, edited[key] !== original[key] ? edited[key] : fresh[key]])) as Draft);
        setBase(latest); setConflict(false); setNotice({ text: copy.reloaded, success: true });
      } catch (failure) { setNotice({ text: errorText(failure, language) }); }
    });
  }
  return <AccountModal title={section === "profile" ? t.profile : copy.vehicle} language={language} onClose={requestClose} closeDisabled={busy}>
    {editing ? <Card>
      {fields.map(([key, label], index) => <Field key={key} label={label} value={draft[key]} onChangeText={value => change(key, value)} editable={!busy} {...inputProps(key, index)}/>)}
      {section === "vehicle" && <Text style={layout.hint}>{t.capacityHint}</Text>}
    </Card> : <View style={layout.group}>
      {(section === "profile" ? [["email", t.email, user.email] as const, ...fields.map(([key, label]) => [key, label, current[key]] as const)]
        : fields.map(([key, label]) => [key, label, key === "batteryCapacityKWh" && current[key] ? `${current[key]} kWh` : current[key]] as const))
        .map(([key, label, value], index) => <View key={key} accessible accessibilityLabel={`${label}: ${value || copy.notSet}`} style={[layout.item, index > 0 && layout.divider]}>
          <Text style={layout.itemLabel}>{label}</Text>
          <Text style={[layout.itemValue, !value && layout.empty]}>{value || copy.notSet}</Text>
        </View>)}
    </View>}
    <Notice text={validationError || notice.text} success={!validationError && notice.success}/>
    {editing && conflict && <Button title={copy.loadLatest} secondary disabled={busy} onPress={() => void loadLatest()}/>}
    {discarding ? <Card>
      <Text accessibilityRole="alert" style={styles.label}>{copy.discardTitle}</Text>
      <Button title={copy.discard} tone="danger" onPress={discard}/>
      <Button title={copy.keep} secondary onPress={() => setDiscarding(null)}/>
    </Card> : editing ? <View style={layout.actions}>
      <Button title={busy ? t.working : t.save} disabled={busy || !canSave} onPress={() => void save()}/>
      <Button title={copy.cancel} secondary disabled={busy} onPress={cancel}/>
    </View> : <Button title={copy.edit} onPress={startEditing}/>}
  </AccountModal>;
}

const profileStyles = themedStyles(colors => StyleSheet.create({
  modal: { flex: 1, backgroundColor: colors.background },
  toolbar: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingLeft: 16, paddingRight: 8, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface },
  toolbarTitle: { flex: 1, fontSize: 17, fontWeight: "600", color: colors.text },
  close: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, alignItems: "center", justifyContent: "center" },
  closeText: { fontSize: 15, fontWeight: "600", color: colors.green },
  group: { borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 16 },
  item: { minHeight: 56, paddingVertical: 12, gap: 2, justifyContent: "center" },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  itemLabel: { fontSize: 13, fontWeight: "600", color: colors.muted },
  itemValue: { fontSize: 15, lineHeight: 21, color: colors.text },
  empty: { color: colors.muted },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted },
  actions: { gap: 4 },
}));
