import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Language } from "../../contracts/account";
import { messages } from "./i18n";
import { useUI, themedStyles } from "./ui";

export type BottomTab = "stations" | "history" | "profile";

function TabIcon({ tab, color }: { tab: BottomTab; color: string }) {
  const { scheme } = useUI();
  const layout = navigationStyles[scheme];
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={layout.icon}>
    {tab === "stations" ? <>
      <View style={[layout.pin, { borderColor: color }]}/><View style={[layout.pinDot, { backgroundColor: color }]}/>
    </> : tab === "history" ? <>
      <View style={[layout.clock, { borderColor: color }]}/><View style={[layout.clockMinute, { backgroundColor: color }]}/><View style={[layout.clockHour, { backgroundColor: color }]}/>
    </> : <>
      <View style={[layout.personHead, { borderColor: color }]}/><View style={[layout.personBody, { borderColor: color }]}/>
    </>}
  </View>;
}

export function BottomNavigation({ active, language, onSelect, operator }: { operator: boolean; active: BottomTab; language: Language; onSelect: (tab: BottomTab) => void }) {
  const { colors, scheme } = useUI();
  const layout = navigationStyles[scheme];
  const t = messages[language];
  return <View style={layout.container}><View accessibilityRole="tablist" style={layout.bar}>
    {(["stations", "history", "profile"] as const).map(tab => {
      const selected = active === tab;
      const label = tab === "profile" ? t.overview : !operator ? t[tab] : tab === "stations"
        ? (language === "sq" ? "Paneli" : "Dashboard") : (language === "sq" ? "Seancat" : "Sessions");
      return <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => onSelect(tab)}
        style={({ pressed }) => [layout.tab, selected && layout.selected, pressed && { opacity: .7 }]}>
        <TabIcon tab={tab} color={selected ? colors.green : colors.muted}/>
        <Text style={[layout.label, selected && layout.selectedLabel]}>{label}</Text>
      </Pressable>;
    })}
  </View></View>;
}

const navigationStyles = themedStyles(colors => StyleSheet.create({
  container: { backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  bar: { flexDirection: "row", width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 12 },
  tab: { flex: 1, minHeight: 56, paddingVertical: 6, paddingHorizontal: 4, borderTopWidth: 2, borderTopColor: "transparent", alignItems: "center", justifyContent: "center", gap: 3 },
  selected: { borderTopColor: colors.green },
  label: { fontSize: 12, lineHeight: 16, fontWeight: "500", color: colors.muted, textAlign: "center" },
  selectedLabel: { color: colors.green, fontWeight: "700" },
  icon: { width: 24, height: 24 },
  pin: { position: "absolute", left: 4, top: 2, width: 16, height: 16, borderWidth: 2, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderBottomLeftRadius: 8, borderBottomRightRadius: 2, transform: [{ rotate: "45deg" }] },
  pinDot: { position: "absolute", left: 10, top: 8, width: 4, height: 4, borderRadius: 2 },
  clock: { position: "absolute", left: 2, top: 2, width: 20, height: 20, borderWidth: 2, borderRadius: 10 },
  clockMinute: { position: "absolute", left: 11, top: 6, width: 2, height: 7, borderRadius: 1 },
  clockHour: { position: "absolute", left: 11, top: 11, width: 6, height: 2, borderRadius: 1 },
  personHead: { position: "absolute", left: 8, top: 2, width: 8, height: 8, borderWidth: 2, borderRadius: 4 },
  personBody: { position: "absolute", left: 3, top: 13, width: 18, height: 9, borderWidth: 2, borderTopLeftRadius: 9, borderTopRightRadius: 9, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
}));
