import { useRef, useState, type ComponentRef, type PropsWithChildren, type Ref } from "react";
import { Image, KeyboardAvoidingView, Modal, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, Pressable, View, type TextInputProps } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { Language } from "../../contracts/account";
import { errorText } from "./i18n";
import { themedStyles, useTheme } from "./theme";
export { themedStyles } from "./theme";

export function useUI() {
  const theme = useTheme();
  return { ...theme, styles: uiStyles[theme.scheme] };
}
export function Brand() {
  const { styles } = useUI();
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
    <Image source={require("../assets/icon.png")} accessible={false} style={{ width: 36, height: 36, borderRadius: 9 }}/>
    <Text style={[styles.brand, { fontSize: 21 }]}>green<Text style={{ fontWeight: "400" }}>charge</Text></Text>
  </View>;
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const { styles, colors } = useUI();
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} style={styles.input} {...props}/></View>;
}
export function Button({ title, onPress, disabled, secondary, tone }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean; tone?: "accent" | "danger" }) {
  const { styles, colors } = useUI();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, secondary && styles.secondary, tone === "accent" && styles.accentButton, tone === "danger" && styles.dangerButton, (disabled || pressed) && { opacity: .6 }]}>
    <Text style={[styles.buttonText, secondary && { color: colors.text }, tone === "accent" && { color: colors.onLime }, tone === "danger" && { color: colors.danger }]}>{title}</Text>
  </Pressable>;
}
export function Card({ children }: PropsWithChildren) {
  const { styles } = useUI();
  return <View style={styles.card}>{children}</View>;
}
export function Notice({ text, success = false }: { text: string; success?: boolean }) {
  const { styles, colors } = useUI();
  return text ? <Text accessibilityRole="alert" style={[styles.notice, success && { color: colors.green, backgroundColor: colors.soft }]}>{text}</Text> : null;
}
export function Screen({ children, language = "sq", refresh, scrollEnabled = true, scrollRef }: PropsWithChildren<{ language?: Language; refresh?: () => Promise<void>; scrollEnabled?: boolean; scrollRef?: Ref<ComponentRef<typeof ScrollView>> }>) {
  const { styles, colors } = useUI();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  async function reload() {
    if (pending.current || !refresh) return;
    pending.current = true; setBusy(true); setError("");
    try { await refresh(); } catch (failure) { setError(errorText(failure, language)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" enabled={Platform.OS === "android"}>
    <ScrollView ref={scrollRef} scrollEnabled={scrollEnabled} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}
      automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
      refreshControl={refresh ? <RefreshControl refreshing={busy} onRefresh={() => void reload()} tintColor={colors.green} /> : undefined}>
      <Notice text={error}/>{children}
    </ScrollView>
  </KeyboardAvoidingView>;
}
export function Chip({ title, selected, onPress, disabled = false }: { title: string; selected: boolean; onPress: () => void; disabled?: boolean }) {
  const { styles, colors } = useUI();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} onPress={onPress} disabled={disabled} style={[styles.chip, selected && { backgroundColor: colors.primary, borderColor: colors.primary }]}><Text style={[styles.chipText, selected && { color: colors.onPrimary }]}>{title}</Text></Pressable>;
}
export function ChoiceField({ label, value, options, onChange, language }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; language: Language;
}) {
  const { styles, colors } = useUI();
  const [open, setOpen] = useState(false);
  const close = language === "sq" ? "Mbyll" : "Close";
  return <View style={styles.field}><Text style={styles.label}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${options.find(item => item.value === value)?.label ?? value}`} onPress={() => setOpen(true)} style={[styles.input, styles.row]}><Text style={[styles.body, { color: colors.text, flex: 1 }]}>{options.find(item => item.value === value)?.label ?? value}</Text><Text style={styles.label}>⌄</Text></Pressable>
    <Modal transparent visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
      <SafeAreaProvider style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityRole="button" accessibilityLabel={close} onPress={() => setOpen(false)} style={[StyleSheet.absoluteFill, { backgroundColor: "#0006" }]}/>
        <SafeAreaView edges={["left", "right", "bottom"]} accessibilityViewIsModal style={{ maxHeight: "80%", backgroundColor: colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20 }}>
          <View style={styles.row}><Text style={[styles.label, { fontSize: 18, flex: 1 }]}>{label}</Text><Button title={close} secondary onPress={() => setOpen(false)}/></View>
          <ScrollView>{options.map(item => <Pressable key={item.value} accessibilityRole="button" accessibilityState={{ selected: item.value === value }} onPress={() => { onChange(item.value); setOpen(false); }} style={[styles.row, { minHeight: 52, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border }]}><Text style={[styles.body, { flex: 1, color: colors.text }]}>{item.label}</Text>{item.value === value && <Text style={styles.label}>✓</Text>}</Pressable>)}</ScrollView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  </View>;
}
const uiStyles = themedStyles(colors => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 32, gap: 16, flexGrow: 1, maxWidth: 720, width: "100%", alignSelf: "center" },
  brand: { fontSize: 23, fontWeight: "800", color: colors.text, letterSpacing: -.8 },
  title: { fontSize: 32, fontWeight: "700", letterSpacing: -.9, color: colors.text },
  hero: { backgroundColor: colors.forest, padding: 22, borderRadius: 24, gap: 12, overflow: "hidden" },
  heroTitle: { fontSize: 30, fontWeight: "700", letterSpacing: -.8, color: colors.onStrong, flexShrink: 1 },
  heroBody: { fontSize: 14, lineHeight: 21, color: colors.onForest },
  body: { fontSize: 14, lineHeight: 23, color: colors.muted },
  field: { gap: 8, marginVertical: 6 },
  label: { fontSize: 13, fontWeight: "600", color: colors.text },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, minHeight: 50, padding: 13, borderRadius: 12, color: colors.text, fontSize: 16 },
  button: { backgroundColor: colors.primary, borderRadius: 13, minHeight: 50, justifyContent: "center", alignItems: "center", padding: 13, marginVertical: 3 },
  buttonText: { color: colors.onPrimary, fontWeight: "700", fontSize: 15, textAlign: "center", flexShrink: 1 },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  accentButton: { backgroundColor: colors.lime },
  dangerButton: { backgroundColor: colors.dangerSurface, borderWidth: 1, borderColor: colors.dangerBorder },
  card: { padding: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface, gap: 12 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 15 },
  notice: { backgroundColor: colors.dangerSurface, color: colors.danger, padding: 12, borderRadius: 8, fontSize: 13, lineHeight: 21 },
  tag: { paddingVertical: 7, paddingHorizontal: 11, borderRadius: 20, overflow: "hidden", backgroundColor: colors.soft, color: colors.green, fontSize: 11, alignSelf: "flex-start" },
  divider: { borderTopWidth: 1, borderTopColor: colors.border, marginVertical: 14 },
  chip: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.surface },
  chipText: { fontSize: 12, fontWeight: "600", color: colors.text },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: { fontSize: 26, fontWeight: "700", color: colors.text },
}));
