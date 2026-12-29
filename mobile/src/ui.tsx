import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type PropsWithChildren, type Ref } from "react";
import { Image, Keyboard, Modal, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, Pressable, View, type TextInputProps } from "react-native";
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
    <Image source={require("../assets/icon.png")} accessible={false} style={{ width: 30, height: 30, borderRadius: 9 }}/>
    <Text style={[styles.brand, { fontSize: 19 }]}>green<Text style={{ fontWeight: "400" }}>charge</Text></Text>
  </View>;
}
type Input = ComponentRef<typeof TextInput>;
const Form = createContext<{ language: Language; focus: (input: Input | null) => void } | null>(null);
type FieldProps = TextInputProps & { label: string; inputRef?: Ref<Input> };

export function Field({ label, inputRef, secureTextEntry, style, onFocus, onBlur, ...props }: FieldProps) {
  const { styles, colors } = useUI();
  const form = useContext(Form);
  const input = useRef<Input>(null);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const sq = form?.language === "sq";
  const toggle = visible ? (sq ? "Fshih fjalëkalimin" : "Hide password") : (sq ? "Shfaq fjalëkalimin" : "Show password");
  return <View style={styles.field}>
    <Text style={[styles.label, focused && { color: colors.green }]}>{label}</Text>
    <View style={{ justifyContent: "center" }}>
      <TextInput ref={value => {
          input.current = value;
          if (typeof inputRef === "function") inputRef(value);
          else if (inputRef) inputRef.current = value;
        }} accessibilityLabel={label} placeholderTextColor={colors.muted}
        selectionColor={colors.green} autoCorrect={secureTextEntry ? false : undefined}
        autoCapitalize={secureTextEntry ? "none" : undefined} {...props}
        secureTextEntry={secureTextEntry && !visible}
        onFocus={event => { setFocused(true); form?.focus(input.current); onFocus?.(event); }}
        onBlur={event => { setFocused(false); setVisible(false); form?.focus(null); onBlur?.(event); }}
        style={[styles.input, secureTextEntry && { paddingRight: 50 }, focused && { borderColor: colors.green }, style]}/>
      {secureTextEntry && <Pressable accessibilityRole="button" accessibilityLabel={toggle} disabled={props.editable === false}
        onPress={() => setVisible(value => !value)} style={({ pressed }) => [styles.eyeButton, pressed && { opacity: .55 }]}>
        <View style={[styles.eye, { borderColor: colors.muted }]}>
          <View style={{ borderRadius: 4, width: 6, height: 6, backgroundColor: colors.muted }}/>
          {!visible && <View style={{ position: "absolute", height: 2, width: 26, backgroundColor: colors.muted, transform: [{ rotate: "45deg" }] }}/>}
        </View>
      </Pressable>}
    </View>
  </View>;
}

export function Sheet({ language, onClose, children }: PropsWithChildren<{ language: Language; onClose: () => void }>) {
  const { styles, colors } = useUI();
  return <Modal transparent animationType="slide" onRequestClose={onClose}>
    <SafeAreaProvider style={{ flex: 1, justifyContent: "flex-end" }}>
      <Pressable accessibilityRole="button" accessibilityLabel={language === "sq" ? "Mbyll" : "Close"} onPress={onClose}
        style={[StyleSheet.absoluteFill, { backgroundColor: "#071e1966" }]}/>
      <SafeAreaView accessibilityViewIsModal edges={["bottom", "left", "right"]} style={styles.sheet}>
        <View accessible={false} style={{ alignSelf: "center", backgroundColor: colors.border, width: 40, height: 4, borderRadius: 2, marginVertical: 10 }}/>
        <Screen language={language} sheet>{children}</Screen>
      </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}

export function Skeleton() {
  const { colors } = useUI();
  return <View accessible={false} style={{ gap: 12 }}>{[0, 1, 2].map(i =>
    <View key={i} style={{ padding: 16, gap: 10, borderRadius: 18, backgroundColor: colors.surface }}>
      <View style={{ height: 14, width: "45%", borderRadius: 7, backgroundColor: colors.border }}/>
      <View style={{ height: 12, width: "75%", borderRadius: 6, backgroundColor: colors.soft }}/>
    </View>)}</View>;
}
export function Button({ title, accessibilityLabel, onPress, disabled, secondary, tone }: { title: string; accessibilityLabel?: string; onPress: () => void; disabled?: boolean; secondary?: boolean; tone?: "accent" | "danger" }) {
  const { styles, colors } = useUI();
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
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
export function Screen({ children, language = "sq", refresh, scrollEnabled = true, scrollRef, sheet = false }: PropsWithChildren<{ sheet?: boolean; language?: Language; refresh?: () => Promise<void>; scrollEnabled?: boolean; scrollRef?: Ref<ComponentRef<typeof ScrollView>> }>) {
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
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const focused = useRef<Input | null>(null);
  const offset = useRef(0);
  function reveal() {
    const field = focused.current;
    if (!field) return;
    requestAnimationFrame(() => scroll.current?.measureInWindow((_x, top, _w, height) => {
      if (field !== focused.current) return;
      field.measureInWindow((_left, y, _width, h) => {
        if (field !== focused.current || !h) return;
        const bottom = Math.min(top + height, Keyboard.metrics()?.screenY ?? Infinity);
        const delta = y + h + 16 > bottom ? y + h + 16 - bottom : Math.min(0, y - top - 28);
        if (delta) scroll.current?.scrollTo({ y: Math.max(0, offset.current + delta), animated: true });
      });
    }));
  }
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", reveal);
    const resized = Keyboard.addListener("keyboardDidChangeFrame", reveal);
    return () => { shown.remove(); resized.remove(); };
  }, []);
  // Android resizes the window. iOS adjusts the scroll insets instead.
  return <Form.Provider value={{ language, focus(input) { focused.current = input; if (input && Keyboard.isVisible()) reveal(); } }}>
    <ScrollView ref={value => {
      scroll.current = value;
      if (typeof scrollRef === "function") scrollRef(value);
      else if (scrollRef) scrollRef.current = value;
    }} style={sheet ? { flexShrink: 1, flexGrow: 0 } : { flex: 1 }} onLayout={reveal} onScroll={event => { offset.current = event.nativeEvent.contentOffset.y; }}
      scrollEventThrottle={16} scrollEnabled={scrollEnabled} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, sheet && {paddingTop: 0, flexGrow: 0}]}
      automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
      refreshControl={refresh ? <RefreshControl refreshing={busy} onRefresh={() => void reload()} tintColor={colors.green} /> : undefined}>
      <Notice text={error}/>{children}
    </ScrollView>
  </Form.Provider>;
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
  content: { padding: 16, paddingBottom: 24, gap: 12, flexGrow: 1, maxWidth: 720, width: "100%", alignSelf: "center" },
  brand: { fontSize: 23, fontWeight: "800", color: colors.text, letterSpacing: -.8 },
  title: { fontSize: 24, fontWeight: "700", letterSpacing: -.5, color: colors.text },
  hero: { backgroundColor: colors.forest, padding: 22, borderRadius: 24, gap: 12, overflow: "hidden" },
  heroTitle: { fontSize: 30, fontWeight: "700", letterSpacing: -.8, color: colors.onStrong, flexShrink: 1 },
  heroBody: { fontSize: 14, lineHeight: 21, color: colors.onForest },
  body: { fontSize: 15, lineHeight: 21, color: colors.muted },
  sheet: { maxHeight: "88%", width: "100%", maxWidth: 720, alignSelf: "center", backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  eyeButton: { position: "absolute", right: 2, width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  eye: { width: 21, height: 15, borderRadius: 10, borderWidth: 1.7, alignItems: "center", justifyContent: "center" },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: "600", color: colors.text },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, minHeight: 48, padding: 13, borderRadius: 12, color: colors.text, fontSize: 16 },
  button: { backgroundColor: colors.primary, borderRadius: 12, minHeight: 48, justifyContent: "center", alignItems: "center", padding: 13, marginVertical: 3 },
  buttonText: { color: colors.onPrimary, fontWeight: "700", fontSize: 15, textAlign: "center", flexShrink: 1 },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  accentButton: { backgroundColor: colors.lime },
  dangerButton: { backgroundColor: colors.dangerSurface, borderWidth: 1, borderColor: colors.dangerBorder },
  card: { padding: 16, borderRadius: 18, backgroundColor: colors.surface, gap: 12 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 15 },
  notice: { backgroundColor: colors.dangerSurface, color: colors.danger, padding: 12, borderRadius: 8, fontSize: 13, lineHeight: 21 },
  tag: { paddingVertical: 7, paddingHorizontal: 11, borderRadius: 20, overflow: "hidden", backgroundColor: colors.soft, color: colors.green, fontSize: 11, alignSelf: "flex-start" },
  divider: { borderTopWidth: 1, borderTopColor: colors.border, marginVertical: 14 },
  chip: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.surface },
  chipText: { fontSize: 12, fontWeight: "600", color: colors.text },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: { fontSize: 26, fontWeight: "700", color: colors.text },
}));
