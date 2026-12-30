import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { Language, Station } from "../../contracts/account";
import { messages, errorText } from "./i18n";
import { navigationUrls, selectStations } from "./station-data";
import { readMapProvider } from "./map-preference";
import { distanceKm, validCoordinates } from "../../shared/map-geometry";
import { hasAppleStationMap, StationMap } from "./StationMap";
import { readInitialLocation } from "./map-location";
import type { MapSession } from "./map-camera";
import { StationSummaryCard } from "./StationSummaryCard";
import { Button, Card, ChoiceField, Chip, Field, Notice, Screen, Sheet, useUI, themedStyles } from "./ui";

export function StationsScreen({ stations, language, refresh, onSelect, stale = false, mapSession, scanAction, readOnly }: { stations: Station[]; language: Language; refresh: () => Promise<void>; onSelect: (stationId: string, connector: number) => void; stale?: boolean; mapSession?: MapSession; scanAction?: ReactNode; readOnly?: boolean }) {
  const { styles, colors, scheme } = useUI();
  const layout = stationStyles[scheme];
  const t = messages[language], sq = language === "sq";
  const localSession = useRef<MapSession>({}), session = mapSession ?? localSession.current;
  const [location, setLocation] = useState(session.location);
  useEffect(() => {
    let mounted = true;
    void readInitialLocation(session).then(point => { if (mounted) setLocation(point); });
    return () => { mounted = false; };
  }, [session]);
  const saved = session.discovery;
  const [search, setSearch] = useState(saved?.search ?? "");
  const [city, setCity] = useState(saved?.city ?? "");
  const [availableOnly, setAvailableOnly] = useState(saved?.availableOnly ?? false);
  const [power, setPower] = useState<"all" | "ac" | "fast">(saved?.power ?? "all");
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"map" | "list">(saved?.mode ?? "map");
  useEffect(() => { session.discovery = { mode, city, power, availableOnly, search }; }, [session, mode, city, power, availableOnly, search]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const navigating = useRef(false);
  const cities = useMemo(() => [...new Set(stations.filter(item => !item.isArchived).map(item => item.city))].sort(), [stations]);
  const shown = useMemo(() => {
    const fold = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const term = fold(search.trim());
    return selectStations(stations, city, availableOnly, power)
      .filter(item => !term || fold([item.name, item.code, item.address, item.city, item.connectorType].join(" ")).includes(term));
  }, [stations, city, availableOnly, power, search]);
  const selected = shown.find(item => item.id === selectedId);
  const filterCount = Number(!!city) + Number(availableOnly) + Number(power !== "all") + Number(!!search.trim());
  const countLabel = sq ? shown.length === 1 ? "1 pikë" : shown.length + " pika" : shown.length === 1 ? "1 station" : shown.length + " stations";
  function clearSelection() { setSelectedId(null); setError(""); }
  function resetFilters() { setCity(""); setSearch(""); setPower("all"); setAvailableOnly(false); clearSelection(); }
  function distance(item: Station) {
    if (!location || !validCoordinates(item)) return;
    const km = distanceKm(location, item);
    return km < 1 ? Math.round(km * 1000) + " m" : km.toFixed(1) + " km";
  }
  async function openMap(station: Station) {
    if (navigating.current) return;
    navigating.current = true;
    try {
      const provider = await readMapProvider();
      const urls = navigationUrls(station, provider, Platform.OS === "ios");
      try { await Linking.openURL(urls.primary); } catch { await Linking.openURL(urls.fallback); }
      setError("");
    } catch (failure) { setError(errorText(failure, language)); }
    finally { navigating.current = false; }
  }
  const floatingToolbar = hasAppleStationMap && mode === "map" && shown.length > 0 && !stale;
  return <View style={{ flex: 1 }}>
    <View style={[layout.toolbar, floatingToolbar && layout.floatingToolbar]}>
      <View style={layout.segments} accessibilityRole="tablist">{(["map", "list"] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: mode === value }}
        accessibilityLabel={value === "map" ? (sq ? "Harta" : "Map") : (sq ? "Lista" : "List")} onPress={() => { clearSelection(); setMode(value); }}
        style={[layout.segment, mode === value && layout.segmentActive]}>
        <Text style={[layout.segmentText, mode === value && { color: colors.onStrong }]}>{value === "map" ? (sq ? "Harta" : "Map") : (sq ? "Lista" : "List")}</Text>
      </Pressable>)}</View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: filtersOpen }} accessibilityLabel={sq ? "Filtrat" : "Filters"}
        onPress={() => setFiltersOpen(true)} style={[layout.filterButton, filterCount > 0 && { backgroundColor: colors.soft }]}>
        <View accessible={false} style={layout.filterIcon}>{[18, 12, 6].map(width => <View key={width} style={{ width, height: 2, backgroundColor: colors.text, borderRadius: 1 }}/>)}</View>
        <Text style={layout.segmentText}>{filterCount || (sq ? "Filtrat" : "Filters")}</Text>
      </Pressable>
      {!selected && scanAction}
    </View>
    {filtersOpen && <Sheet language={language} onClose={() => setFiltersOpen(false)}>
      <Text accessibilityRole="header" style={styles.title}>{sq ? "Kërko dhe filtro" : "Search and filter"}</Text>
      <Field label={sq ? "Kërko pikë" : "Search stations"} placeholder={sq ? "Emri, adresa, kodi ose lidhësi" : "Name, address, code or connector"}
        value={search} onChangeText={setSearch} returnKeyType="search" onSubmitEditing={() => setFiltersOpen(false)}/>
      <ChoiceField label={sq ? "Qyteti" : "City"} value={city} options={[{ value: "", label: t.allCities }, ...cities.map(value => ({ value, label: value }))]} onChange={value => { setCity(value); clearSelection(); }} language={language}/>
      <ChoiceField label={sq ? "Fuqia e pikës" : "Charger rating"} value={power} options={[{ value: "all", label: sq ? "Çdo fuqi" : "Any rating" }, { value: "ac", label: "≤ 22 kW" }, { value: "fast", label: "> 22 kW" }]} onChange={value => { setPower(value as typeof power); clearSelection(); }} language={language}/>
      <Chip title={t.availableOnly} selected={availableOnly} onPress={() => { setAvailableOnly(value => !value); clearSelection(); }}/>
      <Button title={(sq ? "Shfaq " : "Show ") + countLabel} onPress={() => setFiltersOpen(false)}/>
      {filterCount > 0 && <Button title={sq ? "Pastro filtrat" : "Reset filters"} secondary onPress={resetFilters}/>}
    </Sheet>}
    {stale && <Notice text={sq ? "Pa lidhje · Gjendjet janë nga përditësimi i fundit." : "Offline · Showing last known statuses."}/>}
    {!shown.length ? <Screen language={language} refresh={refresh}>
      <Card><Text style={styles.body}>{stations.some(item => !item.isArchived) ? t.noStations : (sq ? "Ende nuk ka pika të publikuara." : "No stations have been published yet.")}</Text>
        {filterCount > 0 && <Button title={sq ? "Pastro filtrat" : "Reset filters"} secondary onPress={resetFilters}/>}
      </Card>
    </Screen> : mode === "map" ?
      <StationMap stations={shown} language={language} stale={stale} selectedId={selected?.id} onSelect={station => setSelectedId(station.id)}
        mapSession={session} location={location}/> :
      <Screen language={language} refresh={refresh}>
        <Text style={styles.label}>{countLabel}</Text>
        {shown.map(station => <Pressable key={station.id} accessibilityRole="button" onPress={() => setSelectedId(station.id)}
          style={({ pressed }) => pressed && { opacity: .68 }}>
          <StationSummaryCard station={station} distance={distance(station)} language={language} stale={stale}/>
        </Pressable>)}
      </Screen>}
    {selected && <Sheet language={language} onClose={clearSelection}>
      <StationSummaryCard station={selected} distance={distance(selected)} language={language} stale={stale}
        onOpen={connector => { clearSelection(); onSelect(selected.id, connector); }} onNavigate={() => void openMap(selected)} onClose={clearSelection} readOnly={readOnly}/>
      {!selected.isDemo && scanAction}
      <Notice text={error}/>
    </Sheet>}
  </View>;
}

const stationStyles = themedStyles(colors => StyleSheet.create({
  toolbar: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 12, paddingVertical: 6, gap: 8, alignItems: "center", backgroundColor: colors.surface },
  floatingToolbar: { position: "absolute", top: 8, left: 8, right: 8, zIndex: 5, borderRadius: 16, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 6, paddingVertical: 4 },
  segments: { flexDirection: "row", flexGrow: 1, flexBasis: 132, borderRadius: 14, backgroundColor: colors.soft, padding: 2 },
  segment: { flex: 1, minHeight: 44, paddingHorizontal: 6, borderRadius: 12, justifyContent: "center", alignItems: "center" },
  segmentActive: { backgroundColor: colors.strong },
  segmentText: { fontSize: 14, fontWeight: "600", color: colors.text },
  filterButton: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border },
  filterIcon: { width: 18, gap: 3, alignItems: "center" },
}));
