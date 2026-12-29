import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import type { Language, Station } from "../../contracts/account";
import { messages, errorText } from "./i18n";
import { navigationUrls, selectStations } from "./station-data";
import { readMapProvider } from "./map-preference";
import { distanceKm, validCoordinates } from "../../shared/map-geometry";
import { StationMap } from "./StationMap";
import { readInitialLocation } from "./map-location";
import type { MapSession } from "./map-camera";
import { StationSummaryCard } from "./StationSummaryCard";
import { Button, Card, ChoiceField, Chip, Field, Icon, Notice, Screen, Sheet, useUI, themedStyles } from "./ui";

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
  const [expanded, setExpanded] = useState(saved?.expanded ?? false);
  useEffect(() => { session.discovery = { expanded, city, power, availableOnly, search }; }, [session, expanded, city, power, availableOnly, search]);
  const { height: windowHeight } = useWindowDimensions();
  // The map previews nearby stations while the list stays reachable below it.
  const mapHeight = Math.round(Math.min(430, Math.max(240, windowHeight * .44)));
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
  const listed = useMemo(() => {
    if (!location) return shown;
    const km = (item: Station) => validCoordinates(item) ? distanceKm(location, item) : Infinity;
    return [...shown].sort((a, b) => km(a) - km(b));
  }, [shown, location]);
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
  const toolbar = <View style={layout.toolbar}>
    <Pressable accessibilityRole="search" accessibilityLabel={sq ? "Kërko pikë" : "Search stations"} onPress={() => setFiltersOpen(true)}
      style={({ pressed }) => [layout.search, pressed && { opacity: .8 }]}>
      <Icon name="search" size={19} color={colors.muted}/>
      <Text numberOfLines={1} style={[layout.searchText, !!search.trim() && { color: colors.text, fontWeight: "600" }]}>{search.trim() || (sq ? "Kërko pikë ose qytet" : "Search station or city")}</Text>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: filtersOpen }} accessibilityLabel={sq ? "Filtrat" : "Filters"}
      onPress={() => setFiltersOpen(true)} style={({ pressed }) => [layout.filterButton, filterCount > 0 && { backgroundColor: colors.primary }, pressed && { opacity: .75 }]}>
      <Icon name="sliders" size={20} color={filterCount > 0 ? colors.onPrimary : colors.text}/>
      {filterCount > 0 && <View style={layout.filterBadge}><Text allowFontScaling={false} style={layout.filterCount}>{filterCount}</Text></View>}
    </Pressable>
    {!selected && scanAction}
  </View>;
  const map = (full: boolean) => <StationMap stations={shown} language={language} stale={stale} selectedId={selected?.id} onSelect={station => setSelectedId(station.id)}
    mapSession={session} location={location} expanded={full} onToggleExpand={() => setExpanded(!full)} topInset={76}/>;
  return <View style={{ flex: 1 }}>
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
    {!shown.length ? <>
      <View style={layout.plainToolbar}>{toolbar}</View>
      {stale && <View style={layout.notice}><Notice text={sq ? "Pa lidhje · Gjendjet janë nga përditësimi i fundit." : "Offline · Showing last known statuses."}/></View>}
      <Screen language={language} refresh={refresh}>
        <Card><Text style={styles.body}>{stations.some(item => !item.isArchived) ? t.noStations : (sq ? "Ende nuk ka pika të publikuara." : "No stations have been published yet.")}</Text>
          {filterCount > 0 && <Button title={sq ? "Pastro filtrat" : "Reset filters"} secondary onPress={resetFilters}/>}
        </Card>
      </Screen>
    </> : expanded ? <View style={{ flex: 1 }}>
      {map(true)}
      <View style={layout.overlay}>{toolbar}{stale && <Notice text={sq ? "Pa lidhje · Gjendjet janë nga përditësimi i fundit." : "Offline · Showing last known statuses."}/>}</View>
    </View> : <View style={{ flex: 1 }}>
      <View style={[layout.mapCard, { height: mapHeight }]}>
        {map(false)}
        <View style={layout.overlay}>{toolbar}</View>
      </View>
      {stale && <View style={layout.notice}><Notice text={sq ? "Pa lidhje · Gjendjet janë nga përditësimi i fundit." : "Offline · Showing last known statuses."}/></View>}
      <Screen language={language} refresh={refresh}>
        <View style={layout.listHeader}>
          <Text accessibilityRole="header" style={styles.section}>{location ? (sq ? "Pranë teje" : "Near you") : (sq ? "Pikat e karikimit" : "Charging stations")}</Text>
          <Text style={layout.listHint}>{countLabel}</Text>
        </View>
        {listed.map(station => <Pressable key={station.id} accessibilityRole="button" accessibilityState={{ selected: station.id === selectedId }}
          onPress={() => setSelectedId(station.id)} style={({ pressed }) => pressed && { opacity: .75, transform: [{ scale: .99 }] }}>
          <StationSummaryCard station={station} distance={distance(station)} language={language} stale={stale}/>
        </Pressable>)}
      </Screen>
    </View>}
    {selected && <Sheet language={language} onClose={clearSelection}>
      <StationSummaryCard station={selected} distance={distance(selected)} language={language} stale={stale}
        onOpen={connector => { clearSelection(); onSelect(selected.id, connector); }} onNavigate={() => void openMap(selected)} onClose={clearSelection} readOnly={readOnly}/>
      {!selected.isDemo && scanAction}
      <Notice text={error}/>
    </Sheet>}
  </View>;
}

const stationStyles = themedStyles(colors => StyleSheet.create({
  toolbar: { flexDirection: "row", gap: 8, alignItems: "center" },
  overlay: { position: "absolute", top: 12, left: 12, right: 12, zIndex: 5, gap: 8 },
  plainToolbar: { paddingHorizontal: 16, paddingBottom: 8 },
  search: { flex: 1, minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, borderRadius: 26, backgroundColor: colors.glass,
    shadowColor: colors.shadow, shadowOpacity: .14, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 5 },
  searchText: { flex: 1, fontSize: 15, color: colors.muted },
  filterButton: { width: 52, height: 52, alignItems: "center", justifyContent: "center", borderRadius: 26, backgroundColor: colors.glass,
    shadowColor: colors.shadow, shadowOpacity: .14, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 5 },
  filterBadge: { position: "absolute", top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, backgroundColor: colors.lime, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.surface },
  filterCount: { fontSize: 11, fontWeight: "800", color: colors.onLime },
  mapCard: { marginHorizontal: 16, borderRadius: 28, overflow: "hidden", backgroundColor: colors.mapBackground,
    shadowColor: colors.shadow, shadowOpacity: .1, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  notice: { paddingHorizontal: 16, paddingTop: 10 },
  listHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap", paddingTop: 2 },
  listHint: { fontSize: 13, fontWeight: "600", color: colors.muted },
}));