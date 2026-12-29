import type { ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { Language } from "../../contracts/account";
import { Icon, useUI, themedStyles } from "./ui";

const sessionColors: Record<string, string> = {
  Active: "#1769e0", Charging: "#1769e0", Connecting: "#8644c5", Finishing: "#8644c5", Completed: "#008443",
  PausedByVehicle: "#b85c00", PausedByCharger: "#b85c00", Faulted: "#d92d35", ConnectionLost: "#d92d35",
};
export const sessionColor = (status: string) => sessionColors[status] ?? "#68756e";
export const levelColor = (level: string) => level === "Error" || level === "Critical" ? "#d92d35" : level === "Warning" ? "#b85c00" : "#68756e";

export function minutesLabel(minutes: number, language: Language) {
  if (!Number.isFinite(minutes) || minutes < 0) return "—";
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} ${language === "sq" ? "orë" : "h"} ${String(minutes % 60).padStart(2, "0")} min` : `${minutes} min`;
}

export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T; onChange: (value: T) => void }) {
  const { colors, scheme } = useUI();
  const layout = adminStyles[scheme];
  return <View accessibilityRole="tablist" accessibilityLabel={label} style={layout.segments}>
    {options.map(([option, title]) => <Pressable key={option} accessibilityRole="tab" accessibilityLabel={title} accessibilityState={{ selected: option === value }}
      onPress={() => onChange(option)} style={({ pressed }) => [layout.segment, option === value && layout.segmentSelected, pressed && { opacity: .7 }]}>
      <Text style={[layout.segmentLabel, option === value && { color: colors.text }]}>{title}</Text>
    </Pressable>)}
  </View>;
}

/** Status label with a colored dot; the text stays readable in dark mode. */
export function Pill({ text, color }: { text: string; color: string }) {
  const { colors, scheme } = useUI();
  const layout = adminStyles[scheme];
  return <View style={[layout.pill, { backgroundColor: color + (scheme === "dark" ? "33" : "1a") }]}>
    <View style={[layout.dot, { backgroundColor: color }]}/>
    <Text numberOfLines={1} style={[layout.pillText, { color: scheme === "dark" ? colors.text : color }]}>{text}</Text>
  </View>;
}

export function Delta({ value, language }: { value: number | null; language: Language }) {
  const { colors, scheme } = useUI();
  const layout = adminStyles[scheme];
  if (value == null) return <Text style={layout.delta}>—</Text>;
  const color = value > 0 ? colors.green : value < 0 ? colors.danger : colors.muted;
  const text = `${value > 0 ? "▲ " : value < 0 ? "▼ " : ""}${Math.abs(value)}%`;
  return <Text accessibilityLabel={`${value > 0 ? "+" : ""}${value}% ${language === "sq" ? "nga periudha e mëparshme" : "vs previous period"}`} style={[layout.delta, { color }]}>{text}</Text>;
}

export function BackBar({ title, onBack, language, action }: { title: string; onBack: () => void; language: Language; action?: ReactNode }) {
  const { scheme, colors } = useUI();
  const layout = adminStyles[scheme];
  return <View style={layout.bar}>
    <Pressable accessibilityRole="button" accessibilityLabel={language === "sq" ? "Kthehu" : "Back"} onPress={onBack} hitSlop={4}
      style={({ pressed }) => [layout.back, pressed && { opacity: .6 }]}>
      <Icon name="chevronLeft" size={20} color={colors.text}/>
    </Pressable>
    <Text accessibilityRole="header" numberOfLines={1} style={layout.barTitle}>{title}</Text>
    {action}
  </View>;
}

export function Group({ title, children, trailing }: { title?: string; children: ReactNode; trailing?: ReactNode }) {
  const { scheme } = useUI();
  const layout = adminStyles[scheme];
  return <View style={layout.section}>
    {title ? <View style={layout.sectionHeader}><Text accessibilityRole="header" style={layout.sectionTitle}>{title}</Text>{trailing}</View> : null}
    <View style={layout.group}>{children}</View>
  </View>;
}

export const adminStyles = themedStyles(colors => StyleSheet.create({
  segments: { flexDirection: "row", flexWrap: "wrap", padding: 4, gap: 4, borderRadius: 18, backgroundColor: colors.soft },
  segment: { flexGrow: 1, flexBasis: "22%", minWidth: 54, minHeight: 44, borderRadius: 14, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  segmentSelected: { backgroundColor: colors.selection, shadowColor: colors.shadow, shadowOpacity: .08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  segmentLabel: { textAlign: "center", fontSize: 13, fontWeight: "600", color: colors.muted },
  pill: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, maxWidth: "100%" },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  delta: { fontSize: 12, fontWeight: "600", color: colors.muted, fontVariant: ["tabular-nums"] },
  bar: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingHorizontal: 16, paddingVertical: 6, backgroundColor: colors.background },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  barTitle: { flex: 1, fontSize: 22, fontWeight: "700", letterSpacing: -.5, color: colors.text },
  section: { gap: 8 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  sectionTitle: { fontSize: 17, fontWeight: "600", color: colors.text },
  group: { borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 16, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  title: { fontSize: 15, fontWeight: "600", color: colors.text },
  meta: { fontSize: 13, lineHeight: 18, color: colors.muted },
  value: { fontSize: 15, fontWeight: "600", color: colors.text, fontVariant: ["tabular-nums"] },
  chevron: { fontSize: 22, color: colors.muted },
  code: { fontSize: 12, lineHeight: 17, color: colors.text, backgroundColor: colors.background, borderRadius: 10, padding: 10, fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace" },
}));
