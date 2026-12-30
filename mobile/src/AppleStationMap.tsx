import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { requireNativeView, requireOptionalNativeModule } from "expo";
import { Platform, Pressable, StyleSheet, Text, View, type ViewProps } from "react-native";
import { validCoordinates, type Coordinates, type MapView } from "../../shared/map-geometry";
import { fitMobileMap, initialMapView, type MapSession } from "./map-camera";
import type { StationMapProps } from "./StationMap";
import { stationSummaryState } from "./station-data";
import { Notice, useUI } from "./ui";

type Camera = Coordinates & { zoom: number; revision: number };
type Pin = Coordinates & { id: string; name: string; label: string; color: string; glyph: string; selected: boolean };
type NativeEvent<T> = { nativeEvent: T };
type AppleMapProps = ViewProps & {
  camera?: Camera;
  pins: Pin[];
  initialLocation: Coordinates | null;
  locationLabel: string;
  dark: boolean;
  onCameraChanged: (event: NativeEvent<Coordinates & { zoom: number; interactive: boolean }>) => void;
  onStationSelected: (event: NativeEvent<{ id: string }>) => void;
  onMapLoadFailed: () => void;
  onMapLoaded: () => void;
};

const appleMapModule = "GreenChargeAppleMaps";
const AppleMapView = Platform.OS === "ios" && requireOptionalNativeModule(appleMapModule)
  ? requireNativeView<AppleMapProps>(appleMapModule) : null;

export const hasAppleStationMap = AppleMapView !== null;

export function AppleStationMap({ stations, language, stale, selectedId, onSelect, mapSession, location }: StationMapProps) {
  const { colors, scheme } = useUI();
  const localSession = useRef<MapSession>({});
  const session = mapSession ?? localSession.current;
  const sq = language === "sq";
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState<Camera>();
  const [failed, setFailed] = useState(false);
  const initialized = useRef(false);
  const points = useMemo(() => stations.filter(validCoordinates), [stations]);
  const initialLocation = location && validCoordinates(location) ? location : null;
  function moveTo(view: MapView) {
    session.view = view;
    setCamera(previous => ({ ...view.center, zoom: view.zoom, revision: (previous?.revision ?? 0) + 1 }));
  }
  useLayoutEffect(() => {
    if (!width || !height) return;
    if (!session.focused && !session.interacted && location !== undefined) {
      session.focused = true;
      moveTo(initialMapView(points, location, width, height));
    } else if (!initialized.current) {
      moveTo(session.view ?? initialMapView(points, location, width, height));
    }
    initialized.current = true;
  }, [width, height, location, points, session]);
  const pins = useMemo(() => points.map(station => {
    const status = stationSummaryState(station, language);
    const lastKnown = stale ? (sq ? "gjendja e fundit: " : "last status: ") : "";
    return {
      id: station.id, name: station.name, latitude: station.latitude, longitude: station.longitude,
      label: `${station.name}, ${lastKnown}${status.text}`,
      color: stale ? "#536b5e" : status.color,
      glyph: stale ? "…" : station.status === "Available" && status.count ? status.count : "ϟ",
      selected: selectedId === station.id,
    };
  }), [points, language, sq, stale, selectedId]);
  if (!AppleMapView) return null;
  function zoom(delta: number) {
    if (!session.view) return;
    session.interacted = true;
    moveTo({ ...session.view, zoom: Math.min(19, Math.max(0, session.view.zoom + delta)) });
  }
  const controls = [styles.control, { backgroundColor: colors.surface, borderColor: colors.border }];
  return <View style={styles.root}>
    <View style={styles.root} onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}>
      <AppleMapView style={StyleSheet.absoluteFill} camera={camera} pins={pins} initialLocation={initialLocation}
        locationLabel={sq ? "Vendndodhja jote në hapje" : "Your location at opening"} dark={scheme === "dark"}
        onMapLoadFailed={() => setFailed(true)} onMapLoaded={() => setFailed(false)}
        onCameraChanged={({ nativeEvent: { latitude, longitude, zoom, interactive } }) => {
          const center = { latitude, longitude };
          if (!validCoordinates(center) || !Number.isFinite(zoom)) return;
          session.view = { center, zoom };
          if (interactive) session.interacted = true;
        }}
        onStationSelected={({ nativeEvent: { id } }) => {
          const station = points.find(item => item.id === id);
          if (station) onSelect(station);
        }}/>
      <View pointerEvents="box-none" style={[styles.stack, { left: 10 }]}>
        {initialLocation && <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Kthehu te vendndodhja fillestare" : "Center on initial location"}
          onPress={() => { session.interacted = true; moveTo({ center: initialLocation, zoom: 15 }); }} style={controls}>
          <Text style={{ color: colors.info, fontSize: 24 }}>◎</Text>
        </Pressable>}
        {points.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Shfaq të gjitha pikat në hartë" : "Fit stations on map"}
          onPress={() => { session.interacted = true; moveTo(fitMobileMap(initialLocation ? [...points, initialLocation] : points, width, height)); }} style={controls}>
          <Text style={{ color: colors.text, fontSize: 25 }}>⤢</Text>
        </Pressable>}
      </View>
      <View pointerEvents="box-none" style={[styles.stack, { right: 10 }]}>
        {([1, -1] as const).map(delta => <Pressable key={delta} accessibilityRole="button"
          accessibilityLabel={delta > 0 ? (sq ? "Afro hartën" : "Zoom in") : (sq ? "Largo hartën" : "Zoom out")}
          onPress={() => zoom(delta)} style={controls}><Text style={{ color: colors.text, fontSize: 24 }}>{delta > 0 ? "+" : "−"}</Text></Pressable>)}
      </View>
    </View>
    {failed && <Notice text={sq ? "Harta nuk u ngarkua plotësisht. Mund të përdorësh edhe listën e pikave." : "The map did not load completely. You can still use the station list."}/>}
    {points.length !== stations.length && <Notice text={sq ? "Disa pika nuk kanë koordinata të vlefshme. Shikoji te Lista." : "Some stations have no valid coordinates. Find them in List."}/>}
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stack: { position: "absolute", bottom: 36, gap: 6 },
  control: { width: 44, height: 44, borderWidth: 1, borderRadius: 14, alignItems: "center", justifyContent: "center" },
});
