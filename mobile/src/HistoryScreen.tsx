import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { Language } from "../../contracts/account";
import { defaultHistoryFilters, historyDateLabel, historyDay, historyScale, historyRange, type HistoryFilters, type HistoryMetric, type HistoryPeriod } from "../../shared/history";
import { useHistoryPage } from "./use-history-page";
import { emptyHistoryPage } from "../../shared/history-query";
import { messages } from "./i18n";
import { Button, Card, ChoiceField, Notice, Screen, useUI, themedStyles } from "./ui";
import { DateField } from "./DateField";

/** Whole minutes between two valid timestamps, or null when the interval cannot be trusted. */
export function sessionMinutes(startedAt: string, endedAt: string) {
  const start = Date.parse(startedAt), end = Date.parse(endedAt);
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? Math.round((end - start) / 60000) : null;
}

export function HistoryScreen({ token, language }: { token: string; language: Language }) {
  const { styles, colors, scheme } = useUI();
  const layout = historyStyles[scheme];
  const t = messages[language]; const sq = language === "sq";
  const [filters, setFilters] = useState<HistoryFilters>(defaultHistoryFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [metric, setMetric] = useState<HistoryMetric>("energy");
  const [selectedKey, setSelectedKey] = useState("");
  const [pageNumber, setPageNumber] = useState(1);
  const [selectedId, setSelectedId] = useState("");
  const result = useHistoryPage(token, filters, pageNumber, selectedKey);
  const metadata = useRef(emptyHistoryPage());
  if (result.data) metadata.current = result.data;
  const { stations, currencies, bounds } = metadata.current;
  const page = result.data ?? emptyHistoryPage();
  const { range, chart, summary } = page;
  const bucket = chart.buckets.find(item => item.key === selectedKey);
  const currency = filters.currency || (currencies.includes("EUR") ? "EUR" : currencies[0] ?? "EUR");
  const number = (value: number) => new Intl.NumberFormat(sq ? "sq-AL" : "en-GB", { maximumFractionDigits: 2 }).format(value);
  const value = (item: typeof chart.buckets[number]) => metric === "energy" ? item.energyKWh : metric === "charges" ? item.charges : item.costs[currency] ?? 0;
  const unit = metric === "energy" ? "kWh" : metric === "cost" ? currency : t.charges;
  const scale = historyScale(chart.buckets.map(value));
  const label = (from: string, until = from) => chart.granularity === "month" ? `${historyDateLabel(from, language, "month")}${from.slice(0, 7) !== until.slice(0, 7) ? ` – ${historyDateLabel(until, language, "month")}` : ""}`
    : `${historyDateLabel(from, language)}${until !== from ? ` – ${historyDateLabel(until, language)}` : ""}`;
  function select(key: string) { setSelectedKey(key); setPageNumber(1); setSelectedId(""); }
  function change(next: HistoryFilters) { setFilters(next); select(""); if (!next.currency && currencies.length > 1 && metric === "cost") setMetric("energy"); }
  function period(next: HistoryPeriod) { change({ ...filters, period: next, from: filters.from || range?.from || bounds?.from || "", until: filters.until || range?.until || bounds?.until || "" }); }
  const date = (timestamp: string) => { const day = historyDay(timestamp); return day ? `${historyDateLabel(day, language)} · ${new Intl.DateTimeFormat(sq ? "sq-AL" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Tirane", hourCycle: "h23" }).format(new Date(timestamp))}` : "—"; };
  const duration = (startedAt: string, endedAt: string) => {
    const minutes = sessionMinutes(startedAt, endedAt);
    if (minutes === null) return "";
    if (minutes < 1) return "< 1 min";
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours} ${sq ? "orë" : "h"} ${String(minutes % 60).padStart(2, "0")} min` : `${minutes} min`;
  };
  const applied = [filters.stationId, filters.energy !== "all", filters.currency].filter(Boolean).length;
  const segmented = <T extends string>(name: string, options: [T, string][], selected: T, onSelect: (value: T) => void) =>
    <View accessibilityRole="tablist" accessibilityLabel={name} style={layout.segments}>
      {options.map(([option, title]) => <Pressable key={option} accessibilityRole="tab" accessibilityLabel={title} accessibilityState={{ selected: option === selected }}
        onPress={() => onSelect(option)} style={({ pressed }) => [layout.segment, option === selected && layout.segmentSelected, pressed && { opacity: .7 }]}>
        <Text style={[layout.segmentLabel, option === selected && { color: colors.text }]}>{title}</Text>
      </Pressable>)}
    </View>;
  const detail = (name: string, text: string) => <View key={name} style={layout.detail}><Text style={layout.detailLabel}>{name}</Text><Text style={layout.detailValue}>{text}</Text></View>;
  return <Screen language={language} refresh={result.reload}>
    <View style={layout.header}>
      <Text accessibilityRole="header" style={styles.title}>{t.history}</Text>
      {page.hasDemo && <Text style={styles.tag}>{t.demoHistory}</Text>}
    </View>
    {result.pending && <Text accessibilityLiveRegion="polite" style={styles.body}>{t.loading}</Text>}
    {result.error && <><Notice text={sq ? "Historiku nuk u rifreskua. Kontrollo datat dhe riprovo." : "History could not refresh. Check the dates and retry."}/>{result.data && <Text style={styles.body}>{sq ? "Po shfaqen të dhënat e fundit." : "Showing the last loaded data."}</Text>}<Button title={t.retry} onPress={() => void result.reload()}/></>}
    {!bounds ? !result.pending && !result.error && <Card><Text style={styles.body}>{t.noHistory}</Text></Card> : <>
      {segmented(sq ? "Periudha" : "Period", [["7d", sq ? "7 ditë" : "7 days"], ["30d", sq ? "30 ditë" : "30 days"], ["6m", sq ? "6 muaj" : "6 months"], ["custom", sq ? "Datat" : "Dates"]], filters.period, period)}
      {result.data && range && <Text style={layout.range}>{historyDateLabel(bucket?.from ?? range.from, language)} – {historyDateLabel(bucket?.until ?? range.until, language)}</Text>}
      {filters.period === "custom" && <View style={layout.dates}>
        <DateField label={sq ? "Nga data" : "From date"} value={filters.from} onChange={from => change({ ...filters, from })} language={language}/>
        <DateField label={sq ? "Deri më" : "Until date"} value={filters.until} onChange={until => change({ ...filters, until })} language={language}/>
      </View>}
      <Notice text={filters.period === "custom" && !historyRange([], filters) ? (sq ? "Plotëso datat dhe vendos datën e fundit pas ose njësoj me të parën." : "Enter valid dates with the end on or after the start.") : ""}/>
      <View style={layout.group}>
        <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Filtrat e historikut" : "History filters"}
          accessibilityState={{ expanded: filtersOpen }} onPress={() => setFiltersOpen(current => !current)}
          style={({ pressed }) => [layout.toggle, pressed && { opacity: .7 }]}>
          <Text style={layout.rowLabel}>{sq ? "Filtrat" : "Filters"}</Text>
          {applied > 0 && <Text style={styles.tag}>{sq ? `Aktivë: ${applied}` : `${applied} applied`}</Text>}
          <Text accessible={false} style={layout.indicator}>{filtersOpen ? "⌃" : "⌄"}</Text>
        </Pressable>
        {filtersOpen && <View style={layout.filters}>
          <ChoiceField label={sq ? "Pika" : "Station"} value={filters.stationId} options={[{ value: "", label: sq ? "Të gjitha pikat" : "All stations" }, ...stations.map(item => ({ value: item.stationId, label: item.stationName }))]} onChange={stationId => change({ ...filters, stationId })} language={language}/>
          <ChoiceField label={sq ? "Energjia për seancë" : "Energy per session"} value={filters.energy} options={[{ value: "all", label: sq ? "Çdo sasi" : "Any amount" }, { value: "small", label: "≤ 10 kWh" }, { value: "medium", label: "> 10–30 kWh" }, { value: "large", label: "> 30 kWh" }]} onChange={energy => change({ ...filters, energy: energy as HistoryFilters["energy"] })} language={language}/>
          {currencies.length > 1 && <ChoiceField label={sq ? "Monedha" : "Currency"} value={filters.currency} options={[{ value: "", label: sq ? "Të gjitha monedhat" : "All currencies" }, ...currencies.map(code => ({ value: code, label: code }))]} onChange={code => change({ ...filters, currency: code })} language={language}/>}
          <Button title={sq ? "Rivendos filtrat" : "Reset filters"} secondary onPress={() => { change(defaultHistoryFilters); setMetric("energy"); }}/>
        </View>}
      </View>
      {result.data && <>
        <View accessibilityRole="summary" style={[layout.group, layout.summary]}>
          <View accessible accessibilityLabel={`${t.energy}: ${number(summary.energyKWh)} kWh`} style={layout.stat}>
            <Text style={layout.detailLabel}>{t.energy}</Text>
            <Text style={layout.statValue}>{number(summary.energyKWh)} <Text style={layout.statUnit}>kWh</Text></Text>
          </View>
          <View accessible accessibilityLabel={`${t.charges}: ${summary.charges}`} style={layout.stat}>
            <Text style={layout.detailLabel}>{t.charges}</Text>
            <Text style={layout.statValue}>{summary.charges}</Text>
          </View>
          <View accessible style={layout.stat}>
            <Text style={layout.detailLabel}>{t.calculatedCost}</Text>
            {Object.entries(summary.costs).map(([code, total]) => <Text key={code} style={layout.statValue}>{number(total)} <Text style={layout.statUnit}>{code}</Text></Text>)}
            {!page.total && <Text style={layout.statValue}>0 <Text style={layout.statUnit}>{currency}</Text></Text>}
          </View>
        </View>
        <Card>
          <Text accessibilityRole="header" style={layout.sectionTitle}>{sq ? "Karikimet në kohë" : "Charging over time"}</Text>
          {segmented(sq ? "Matja" : "Measure", [["energy", t.energy], ["cost", sq ? "Kostoja" : "Cost"], ["charges", t.charges]], metric, item => { if (item === "cost" && !filters.currency && currencies.length > 1) change({ ...filters, currency }); setMetric(item); })}
          <Text style={layout.hint}>{unit} · {sq ? "Prek një kolonë për seancat e saj." : "Tap a bar for its sessions."}</Text>
          {chart.buckets.some(item => item.charges > 0) ? <View style={layout.chart}>
            <View accessible={false} style={layout.ticks}>{[...scale.ticks].reverse().map(tick => <Text key={tick} style={layout.tick}>{number(tick)}</Text>)}</View>
            <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={layout.bars}>
              {chart.buckets.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: selectedKey === item.key }} accessibilityLabel={`${label(item.from, item.until)}: ${number(value(item))} ${unit}, ${item.charges} ${t.charges}`} onPress={() => select(selectedKey === item.key ? "" : item.key)} style={layout.barSlot}>
                <View style={[layout.barTrack, { borderBottomColor: colors.muted }]}><View style={[layout.bar, { height: Math.max(0, value(item)) / scale.max * 160, backgroundColor: selectedKey === item.key ? colors.green : colors.chartBar }]}/></View>
                <Text style={[layout.tick, { color: selectedKey === item.key ? colors.green : colors.text }]}>{chart.granularity === "month" ? historyDateLabel(item.from, language, "month", true) : new Date(item.date).getUTCDate()}</Text>
              </Pressable>)}
            </ScrollView>
          </View> : <Text style={styles.body}>{sq ? "Asnjë seancë për këta filtra." : "No sessions match these filters."}</Text>}
          {bucket && <><Text style={layout.rowLabel}>{label(bucket.from, bucket.until)} · {number(value(bucket))} {unit}</Text><Button title={sq ? "Shfaq gjithë periudhën" : "Show the whole period"} secondary onPress={() => select("")}/></>}
        </Card>
        <Text accessibilityRole="header" style={layout.sectionTitle}>{page.total ? `${page.offset + 1}–${page.offset + page.items.length} / ${page.total}` : "0"} {t.charges.toLowerCase()}</Text>
        {page.items.length > 0 && <View style={layout.group}>
          {page.items.map((item, index) => {
            const open = selectedId === item.id;
            const time = duration(item.startedAt, item.endedAt);
            return <View key={item.id} style={index > 0 && layout.divider}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
                accessibilityLabel={`${item.stationName}, ${date(item.endedAt)}, ${number(item.energyKWh)} kWh, ${number(item.totalCost)} ${item.currency}`}
                onPress={() => setSelectedId(open ? "" : item.id)} style={({ pressed }) => [layout.session, pressed && { opacity: .7 }]}>
                <View style={layout.sessionCopy}>
                  <Text style={layout.rowLabel} numberOfLines={2}>{item.stationName}</Text>
                  <Text style={layout.hint}>{date(item.endedAt)}</Text>
                </View>
                <View style={layout.sessionMetrics}>
                  <Text style={layout.metricValue}>{number(item.energyKWh)} kWh</Text>
                  <Text style={[layout.hint, layout.tabular]}>{number(item.totalCost)} {item.currency}</Text>
                </View>
                <Text accessible={false} style={layout.indicator}>{open ? "⌃" : "⌄"}</Text>
              </Pressable>
              {open && <View style={layout.details}>
                {detail(t.started, date(item.startedAt))}
                {detail(t.finished, date(item.endedAt))}
                {time ? detail(sq ? "Kohëzgjatja" : "Duration", time) : null}
                {detail(t.pricePerKWh, `${number(item.unitPriceSnapshot)} ${item.currency}`)}
                <Text style={layout.hint}>{t.noPayment}</Text>
              </View>}
            </View>;
          })}
        </View>}
        {!page.total && <Card><Text style={styles.body}>{sq ? "Ndrysho ditën ose zgjero filtrat." : "Choose another day or broaden the filters."}</Text></Card>}
        {page.pages > 1 && <View style={layout.pager}>
          <Button title={sq ? "← Para" : "← Previous"} secondary disabled={page.page === 1} onPress={() => { setPageNumber(page.page - 1); setSelectedId(""); }}/>
          <Text style={[layout.rowLabel, layout.tabular]}>{page.page}/{page.pages}</Text>
          <Button title={sq ? "Tjetër →" : "Next →"} secondary disabled={page.page === page.pages} onPress={() => { setPageNumber(page.page + 1); setSelectedId(""); }}/>
        </View>}
      </>}
    </>}
  </Screen>;
}

const historyStyles = themedStyles(colors => StyleSheet.create({
  header: { gap: 8 },
  range: { fontSize: 13, color: colors.muted, fontVariant: ["tabular-nums"] },
  dates: { gap: 12 },
  segments: { flexDirection: "row", flexWrap: "wrap", padding: 4, gap: 4, borderRadius: 12, backgroundColor: colors.soft },
  segment: { flexGrow: 1, flexBasis: "22%", minWidth: 54, minHeight: 44, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  segmentSelected: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  segmentLabel: { textAlign: "center", fontSize: 13, fontWeight: "600", color: colors.muted },
  group: { borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 16, overflow: "hidden" },
  toggle: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 },
  filters: { gap: 12, paddingBottom: 16 },
  indicator: { marginLeft: "auto", fontSize: 17, color: colors.green },
  summary: { flexDirection: "row", flexWrap: "wrap", paddingVertical: 16, rowGap: 12 },
  stat: { flexGrow: 1, flexBasis: 96, gap: 2 },
  statValue: { fontSize: 20, fontWeight: "700", color: colors.text, fontVariant: ["tabular-nums"] },
  statUnit: { fontSize: 13, fontWeight: "500", color: colors.muted },
  sectionTitle: { fontSize: 17, fontWeight: "600", color: colors.text },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted },
  chart: { flexDirection: "row", gap: 4 },
  ticks: { width: 38, height: 160, justifyContent: "space-between" },
  tick: { fontSize: 11, color: colors.muted, fontVariant: ["tabular-nums"] },
  bars: { gap: 4, paddingHorizontal: 4 },
  barSlot: { width: 44, alignItems: "center", gap: 8 },
  barTrack: { height: 160, width: "100%", justifyContent: "flex-end", alignItems: "center", borderBottomWidth: 1 },
  bar: { width: 24, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  session: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingVertical: 12 },
  sessionCopy: { flex: 1, gap: 2 },
  sessionMetrics: { alignItems: "flex-end", gap: 2 },
  rowLabel: { fontSize: 15, fontWeight: "600", color: colors.text },
  metricValue: { fontSize: 15, fontWeight: "600", color: colors.text, fontVariant: ["tabular-nums"] },
  tabular: { fontVariant: ["tabular-nums"] },
  details: { gap: 8, paddingBottom: 12 },
  detail: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  detailLabel: { fontSize: 13, fontWeight: "600", color: colors.muted },
  detailValue: { fontSize: 15, color: colors.text, fontVariant: ["tabular-nums"], flexShrink: 1, textAlign: "right" },
  pager: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
}));
