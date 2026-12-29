import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type PropsWithChildren, type ReactNode, type Ref } from "react";
import { Image, Keyboard, Modal, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, Pressable, View, type TextInputProps } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { Language } from "../../contracts/account";
import { errorText } from "./i18n";
import { Icon, type IconName } from "./icons";
import { themedStyles, useTheme } from "./theme";
export { themedStyles } from "./theme";
export { Icon, type IconName } from "./icons";

export function useUI() {
  const theme = useTheme();
  return { ...theme, styles: uiStyles[theme.scheme] };
}
export function Brand({ compact = false, inverse = false }: { compact?: boolean; inverse?: boolean }) {
  const { styles, colors } = useUI();
  return <View accessible accessibilityLabel="GreenCharge" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
    <Image source={require("../assets/icon.png")} accessible={false} style={{ width: compact ? 34 : 38, height: compact ? 34 : 38, borderRadius: compact ? 11 : 12 }}/>
    <Text style={[styles.brand, { fontSize: compact ? 19 : 21 }, inverse && { color: colors.onCockpit }]}>green<Text style={{ fontWeight: "400" }}>charge</Text></Text>
  </View>;
}
export function BrandMark({ size = 38 }: { size?: number }) {
  return <Image source={require("../assets/icon.png")} accessible accessibilityLabel="GreenCharge" style={{ width: size, height: size, borderRadius: size * .32 }}/>;
}
export function IconButton({ icon, label, onPress, badge, tone = "glass", size = 44, disabled }: {
  icon: IconName; label: string; onPress: () => void; badge?: number | string; tone?: "glass" | "plain" | "primary" | "accent"; size?: number; disabled?: boolean;
}) {
  const { styles, colors } = useUI();
  const fill = tone === "primary" ? colors.primary : tone === "accent" ? colors.lime : tone === "plain" ? "transparent" : colors.elevated;
  const ink = tone === "primary" ? colors.onPrimary : tone === "accent" ? colors.onLime : colors.text;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} hitSlop={size < 44 ? (44 - size) / 2 : undefined} onPress={onPress}
    style={({ pressed }) => [styles.iconButton, { width: size, height: size, borderRadius: size / 2, backgroundColor: fill }, tone === "glass" && styles.floating, (pressed || disabled) && { opacity: .6, transform: [{ scale: .96 }] }]}>
    <Icon name={icon} size={Math.round(size * .46)} color={ink}/>
    {badge ? <View style={styles.badge}><Text allowFontScaling={false} style={styles.badgeText}>{badge}</Text></View> : null}
  </Pressable>;
}
export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  const { colors } = useUI();
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase()).join("") || "?";
  return <View accessible={false} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.forest, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.lime }}>
    <Text allowFontScaling={false} style={{ color: colors.lime, fontSize: size * .36, fontWeight: "700", letterSpacing: .5 }}>{initials}</Text>
  </View>;
}
export function SectionHeader({ title, action, onAction, actionLabel }: { title: string; action?: string; onAction?: () => void; actionLabel?: string }) {
  const { styles, colors } = useUI();
  return <View style={[styles.row, { marginTop: 6, minHeight: 32 }]}>
    <Text accessibilityRole="header" style={styles.section}>{title}</Text>
    {action && onAction && <Pressable accessibilityRole="button" accessibilityLabel={actionLabel ?? action} hitSlop={10} onPress={onAction}
      style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", opacity: pressed ? .6 : 1 })}>
      <Text style={{ fontSize: 14, fontWeight: "600", color: colors.accentText }}>{action}</Text>
    </Pressable>}
  </View>;
}
export function Group({ children }: PropsWithChildren) {
  const { styles } = useUI();
  return <View style={styles.group}>{children}</View>;
}
export function Row({ icon, title, value, onPress, danger, last, accessibilityLabel, trailing }: {
  icon?: IconName; title: string; value?: string; onPress?: () => void; danger?: boolean; last?: boolean; accessibilityLabel?: string; trailing?: ReactNode;
}) {
  const { styles, colors } = useUI();
  const ink = danger ? colors.danger : colors.text;
  const body = <>
    {icon && <View style={[styles.rowIcon, danger && { backgroundColor: colors.dangerSurface }]}><Icon name={icon} size={18} color={danger ? colors.danger : colors.accentText}/></View>}
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={[styles.rowTitle, { color: ink }]}>{title}</Text>
      {value ? <Text numberOfLines={2} style={styles.rowValue}>{value}</Text> : null}
    </View>
    {trailing}
    {onPress && !trailing && <Icon name="chevronRight" size={18} color={colors.muted}/>}
  </>;
  const style = [styles.groupRow, last && { borderBottomWidth: 0 }];
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? (value ? `${title}, ${value}` : title)} onPress={onPress}
    style={({ pressed }) => [style, pressed && { backgroundColor: colors.soft }]}>{body}</Pressable> : <View style={style}>{body}</View>;
}
export function Segmented<T extends string>({ value, options, onChange, label, disabled }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; label?: string; disabled?: boolean }) {
  const { styles } = useUI();
  return <View accessibilityRole="tablist" accessibilityLabel={label} style={styles.segmented}>
    {options.map(option => {
      const selected = option.value === value;
      return <Pressable key={option.value} accessibilityRole="tab" accessibilityLabel={option.label} accessibilityState={{ selected, disabled: !!disabled }} disabled={disabled}
        onPress={() => onChange(option.value)} style={({ pressed }) => [styles.segment, selected && styles.segmentSelected, pressed && !selected && { opacity: .65 }]}>
        <Text numberOfLines={1} style={[styles.segmentText, selected && styles.segmentTextSelected]}>{option.label}</Text>
      </Pressable>;
    })}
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
        style={[styles.input, secureTextEntry && { paddingRight: 50 }, focused && { borderColor: colors.green, backgroundColor: colors.surface }, props.editable === false && { opacity: .6 }, style]}/>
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
        style={[StyleSheet.absoluteFill, { backgroundColor: "#040c0a80" }]}/>
      <SafeAreaView accessibilityViewIsModal edges={["bottom", "left", "right"]} style={styles.sheet}>
        <View accessible={false} style={{ alignSelf: "center", backgroundColor: colors.border, width: 44, height: 5, borderRadius: 3, marginTop: 10, marginBottom: 6 }}/>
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
export function Button({ title, accessibilityLabel, onPress, disabled, secondary, tone, compact }: { title: string; accessibilityLabel?: string; onPress: () => void; disabled?: boolean; secondary?: boolean; tone?: "accent" | "danger"; compact?: boolean }) {
  const { styles, colors } = useUI();
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, secondary && styles.secondary, tone === "accent" && styles.accentButton, tone === "danger" && styles.dangerButton, compact && styles.compactButton, (disabled || pressed) && { opacity: .6 }, pressed && { transform: [{ scale: .98 }] }]}>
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
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${options.find(item => item.value === value)?.label ?? value}`} onPress={() => setOpen(true)} style={[styles.input, styles.row]}><Text style={[styles.body, { color: colors.text, flex: 1 }]}>{options.find(item => item.value === value)?.label ?? value}</Text><Icon name="chevronDown" size={16} color={colors.muted}/></Pressable>
    <Modal transparent visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
      <SafeAreaProvider style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityRole="button" accessibilityLabel={close} onPress={() => setOpen(false)} style={[StyleSheet.absoluteFill, { backgroundColor: "#0006" }]}/>
        <SafeAreaView edges={["left", "right", "bottom"]} accessibilityViewIsModal style={{ maxHeight: "80%", backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20 }}>
          <View style={styles.row}><Text style={[styles.label, { fontSize: 18, flex: 1 }]}>{label}</Text><Button title={close} secondary onPress={() => setOpen(false)}/></View>
          <ScrollView>{options.map(item => <Pressable key={item.value} accessibilityRole="button" accessibilityState={{ selected: item.value === value }} onPress={() => { onChange(item.value); setOpen(false); }} style={[styles.row, { minHeight: 52, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border }]}><Text style={[styles.body, { flex: 1, color: colors.text }]}>{item.label}</Text>{item.value === value && <Icon name="check" size={18} color={colors.accentText}/>}</Pressable>)}</ScrollView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  </View>;
}
const uiStyles = themedStyles(colors => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, paddingBottom: 28, gap: 14, flexGrow: 1, maxWidth: 720, width: "100%", alignSelf: "center" },
  brand: { fontSize: 23, fontWeight: "800", color: colors.text, letterSpacing: -.8 },
  title: { fontSize: 28, fontWeight: "700", letterSpacing: -.8, color: colors.text },
  section: { fontSize: 17, fontWeight: "700", letterSpacing: -.2, color: colors.text, flexShrink: 1 },
  hero: { backgroundColor: colors.forest, padding: 22, borderRadius: 26, gap: 12, overflow: "hidden" },
  heroTitle: { fontSize: 30, fontWeight: "700", letterSpacing: -.8, color: colors.onStrong, flexShrink: 1 },
  heroBody: { fontSize: 14, lineHeight: 21, color: colors.onForest },
  body: { fontSize: 15, lineHeight: 21, color: colors.muted },
  sheet: { maxHeight: "90%", width: "100%", maxWidth: 720, alignSelf: "center", backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  eyeButton: { position: "absolute", right: 2, width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  eye: { width: 21, height: 15, borderRadius: 10, borderWidth: 1.7, alignItems: "center", justifyContent: "center" },
  field: { gap: 7 },
  label: { fontSize: 13, fontWeight: "600", color: colors.text },
  input: { borderWidth: 1.5, borderColor: colors.soft, backgroundColor: colors.soft, minHeight: 52, paddingHorizontal: 15, paddingVertical: 13, borderRadius: 14, color: colors.text, fontSize: 16 },
  button: { backgroundColor: colors.primary, borderRadius: 16, minHeight: 54, justifyContent: "center", alignItems: "center", paddingVertical: 14, paddingHorizontal: 18, marginVertical: 2 },
  buttonText: { color: colors.onPrimary, fontWeight: "700", fontSize: 16, letterSpacing: -.1, textAlign: "center", flexShrink: 1 },
  secondary: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border },
  accentButton: { backgroundColor: colors.lime },
  dangerButton: { backgroundColor: colors.dangerSurface, borderWidth: 1, borderColor: colors.dangerBorder },
  compactButton: { minHeight: 50, minWidth: 50, borderRadius: 25, paddingVertical: 10, paddingHorizontal: 16, marginVertical: 0, ...shadow(colors, .12, 14) },
  card: { padding: 18, borderRadius: 22, backgroundColor: colors.surface, gap: 12, ...shadow(colors, .06) },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14 },
  notice: { backgroundColor: colors.dangerSurface, color: colors.danger, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, fontSize: 13, lineHeight: 20, overflow: "hidden" },
  tag: { paddingVertical: 6, paddingHorizontal: 11, borderRadius: 999, overflow: "hidden", backgroundColor: colors.soft, color: colors.accentText, fontSize: 12, fontWeight: "600", alignSelf: "flex-start" },
  divider: { borderTopWidth: 1, borderTopColor: colors.border, marginVertical: 14 },
  chip: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 10, justifyContent: "center", alignItems: "center", borderWidth: 1.5, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.surface },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.text },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: { fontSize: 28, fontWeight: "700", letterSpacing: -.6, color: colors.text, fontVariant: ["tabular-nums"] },
  floating: shadow(colors, .12, 14),
  iconButton: { alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: -2, right: -2, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.lime, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.background },
  badgeText: { fontSize: 10, fontWeight: "800", color: colors.onLime },
  group: { borderRadius: 22, backgroundColor: colors.surface, overflow: "hidden", ...shadow(colors, .05) },
  groupRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.soft, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 16, fontWeight: "600", color: colors.text },
  rowValue: { fontSize: 13, lineHeight: 18, color: colors.muted },
  segmented: { flexDirection: "row", padding: 4, gap: 4, borderRadius: 16, backgroundColor: colors.soft },
  segment: { flex: 1, minHeight: 40, borderRadius: 12, paddingHorizontal: 8, alignItems: "center", justifyContent: "center" },
  segmentSelected: { backgroundColor: colors.selection, ...shadow(colors, .08, 6) },
  segmentText: { fontSize: 14, fontWeight: "600", color: colors.muted },
  segmentTextSelected: { color: colors.text, fontWeight: "700" },
}));
function shadow(colors: { shadow: string }, opacity: number, radius = 18) {
  return { shadowColor: colors.shadow, shadowOpacity: opacity, shadowRadius: radius, shadowOffset: { width: 0, height: radius / 3 }, elevation: Math.round(radius / 4) };
}
