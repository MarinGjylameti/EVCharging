import { useState } from "react";
import { Modal, Platform, Pressable, Text, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Language } from "../../contracts/account";
import { historyDateLabel } from "../../shared/history";
import { calendarDate, calendarDay } from "./calendar-date";
import { Button, useUI } from "./ui";

export function DateField({ label, value, language, onChange, mode = "date" }: {
  label: string; value: string; language: Language; onChange: (value: string) => void; mode?: "date" | "time";
}) {
  const time = mode === "time";
  const initial = () => time ? new Date("2000-01-01T" + (value || "00:00")) : calendarDate(value);
  const select = (date: Date) => onChange(time ? String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0") : calendarDay(date));
  const { styles, colors, scheme } = useUI();
  const [open, setOpen] = useState(false), [draft, setDraft] = useState(initial);
  const insets = useSafeAreaInsets();
  const text = time ? value || "00:00" : value ? historyDateLabel(value, language) : language === "sq" ? "Zgjidh datën" : "Choose a date";
  const picker = <DateTimePicker value={draft} mode={mode} display={Platform.OS === "ios" ? "spinner" : "default"} themeVariant={scheme} onChange={(event, date) => {
    if (Platform.OS === "android") { setOpen(false); if (event.type === "set" && date) select(date); }
    else if (date) setDraft(date);
  }}/>;
  return <View style={styles.field}><Text style={styles.label}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${text}`} style={styles.input} onPress={() => { setDraft(initial()); setOpen(true); }}><Text style={[styles.body, { color: colors.text }]}>{text}</Text></Pressable>
    {open && (Platform.OS === "android" ? picker : <Modal transparent animationType="slide" onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "#0006" }}><View accessibilityViewIsModal style={{ backgroundColor: colors.surface, padding: 20, paddingBottom: insets.bottom + 20, borderTopLeftRadius: 22, borderTopRightRadius: 22 }}>
        <Text style={[styles.label, { fontSize: 18 }]}>{label}</Text>{picker}
        <View style={styles.row}><Button title={language === "sq" ? "Anulo" : "Cancel"} secondary onPress={() => setOpen(false)}/><Button title={language === "sq" ? "Zgjidh" : "Choose"} onPress={() => { select(draft); setOpen(false); }}/></View>
      </View></View>
    </Modal>)}
  </View>;
}
