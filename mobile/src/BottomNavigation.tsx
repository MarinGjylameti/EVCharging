import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Language } from "../../contracts/account";
import { messages } from "./i18n";
import { Icon, useUI, themedStyles, type IconName } from "./ui";

export type BottomTab = "stations" | "history" | "profile";

export function BottomNavigation({ active, language, onSelect, operator }: { operator: boolean; active: BottomTab; language: Language; onSelect: (tab: BottomTab) => void }) {
  const { colors, scheme } = useUI();
  const layout = navigationStyles[scheme];
  const t = messages[language];
  return <View style={layout.container}><View accessibilityRole="tablist" style={layout.bar}>
    {(["stations", "history", "profile"] as const).map(tab => {
      const selected = active === tab;
      const label = tab === "profile" ? t.overview : !operator ? t[tab] : tab === "stations"
        ? (language === "sq" ? "Paneli" : "Dashboard") : (language === "sq" ? "Seancat" : "Sessions");
      const icon: IconName = tab === "profile" ? "user" : tab === "history" ? (operator ? "pulse" : "chart") : operator ? "grid" : "map";
      return <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => onSelect(tab)}
        style={({ pressed }) => [layout.tab, selected && layout.selected, pressed && { opacity: .75, transform: [{ scale: .97 }] }]}>
        <Icon name={icon} size={21} color={selected ? colors.onLime : layout.idle.color}/>
        <Text numberOfLines={1} style={[layout.label, selected && layout.selectedLabel]}>{label}</Text>
      </Pressable>;
    })}
  </View></View>;
}

const navigationStyles = themedStyles(colors => StyleSheet.create({
  container: { backgroundColor: colors.background, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 },
  bar: { flexDirection: "row", width: "100%", maxWidth: 560, alignSelf: "center", padding: 6, gap: 4, borderRadius: 30,
    backgroundColor: colors.cockpit, borderWidth: 1, borderColor: colors.cockpitLine,
    shadowColor: "#000000", shadowOpacity: .18, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  tab: { flex: 1, minHeight: 50, borderRadius: 24, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", gap: 2 },
  selected: { flexDirection: "row", gap: 8, flex: 1.5, backgroundColor: colors.lime },
  idle: { color: colors.cockpitMuted },
  label: { fontSize: 11, lineHeight: 14, fontWeight: "600", color: colors.cockpitMuted, textAlign: "center", flexShrink: 1 },
  selectedLabel: { fontSize: 14, lineHeight: 18, color: colors.onLime, fontWeight: "700" },
}));
