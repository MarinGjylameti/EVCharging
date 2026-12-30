import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Animated, Linking, PanResponder, Pressable, Text, View, type GestureResponderEvent } from "react-native";
import { AppleStationMap, hasAppleStationMap } from "./AppleStationMap";
import type { Language, Station } from "../../contracts/account";
import { fromWorldPixels, pinchMapView, toWorldPixels, validCoordinates, type Coordinates, type MapView, type WorldPoint } from "../../shared/map-geometry";
import { mapScene, mapTranslation } from "./map-scene";
import { fitMobileMap, initialMapView, type MapSession } from "./map-camera";
import { stationSummaryState } from "./station-data";
import { MapTile } from "./MapTile";
import { Button, Notice, useUI } from "./ui";

const markerLabels: Record<Station["status"], string> = {
  Available: "✓", Charging: "ϟ", Occupied: "−", Unknown: "…", OutOfService: "×", Maintenance: "Ⅱ",
};
type Gesture = { view: MapView; points: WorldPoint[] };
const midpoint = (points: WorldPoint[]) => ({ x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 });
const distance = (points: WorldPoint[]) => Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);

export type StationMapProps = {
  stations: Station[]; language: Language; stale: boolean; selectedId?: string; onSelect: (station: Station) => void; onInteraction?: (active: boolean) => void;
  mapSession?: MapSession; location?: Coordinates | null;
};

export const StationMap = hasAppleStationMap ? AppleStationMap : TileStationMap;
export { hasAppleStationMap };

function TileStationMap({ stations, language, stale, selectedId, onSelect, onInteraction, mapSession, location }: StationMapProps) {
  const { colors, scheme } = useUI();
  const sq = language === "sq", mapRef = useRef<ComponentRef<typeof View>>(null), origin = useRef({ x: 0, y: 0 });
  const localSession = useRef<MapSession>({}), session = mapSession ?? localSession.current;
  const [height, setHeight] = useState(360);
  const [width, setWidth] = useState(0), [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
  const tileFailed = useCallback(() => setFailed(true), []);
  const points = useMemo(() => stations.filter(validCoordinates), [stations]);
  const key = useMemo(() => `${width}:${height}:${points.map(point => `${point.id}:${point.latitude}:${point.longitude}`).join(";")}`, [width, height, points]);
  // Gesture frames change the camera, not its initial fit or nearest station.
  const initial = useMemo(() => initialMapView(points, location, width, height), [points, location, width, height]);
  const [moved, setMoved] = useState<{ key: string; view: MapView } | null>(null);
  const view = moved?.key === key ? moved.view : session.view ?? initial;
  const scene = mapScene(view, initial.center, width, height);
  const current = useRef({ view, key, width, origin: initial.center, sceneKey: scene.key });
  current.current = { view, key, width, origin: initial.center, sceneKey: scene.key };
  const live = useRef({ key, view });
  const latestView = () => live.current.key === current.current.key ? live.current.view : current.current.view;
  const [translation] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }, { useNativeDriver: true }));
  const gesture = useRef<Gesture | null>(null);
  const touchStart = useRef<Gesture | null>(null);
  const pending = useRef<{ key: string; view: MapView } | null>(null), frame = useRef<number | null>(null);
  function flushMove() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    const next = pending.current; pending.current = null;
    if (next && next.key === current.current.key && (next.view.zoom !== current.current.view.zoom
      || mapScene(next.view, current.current.origin, current.current.width, height).key !== current.current.sceneKey)) setMoved(next);
  }
  function queueMove(next: MapView) {
    session.view = next;
    live.current = pending.current = { key: current.current.key, view: next };
    if (next.zoom === current.current.view.zoom) translation.setValue(mapTranslation(next, current.current.origin));
    if (frame.current === null) frame.current = requestAnimationFrame(flushMove);
  }
  const touchPoints = (event: GestureResponderEvent) => event.nativeEvent.touches.slice(0, 2).map(touch => ({ x: touch.pageX, y: touch.pageY }));
  const localMidpoint = (points: WorldPoint[]) => { const point = midpoint(points); return { x: point.x - origin.current.x, y: point.y - origin.current.y }; };
  function rebaseTouches(event: GestureResponderEvent) {
    const points = touchPoints(event);
    if (gesture.current && points.length && points.length !== gesture.current.points.length) gesture.current = { view: latestView(), points };
  }
  function finishGesture() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null; pending.current = null;
    if (gesture.current && live.current.key === current.current.key) setMoved(live.current);
    gesture.current = null; touchStart.current = null; onInteraction?.(false);
  }
  useLayoutEffect(() => {
    if (live.current.key !== key) {
      live.current = { key, view };
      if (gesture.current || touchStart.current) onInteraction?.(false);
      gesture.current = null; touchStart.current = null;
    }
    if (width > 0 && !session.focused && !session.interacted && location !== undefined) {
      session.focused = true; session.view = initial; live.current = { key, view: initial }; setMoved(live.current);
    } else if (width > 0 && !session.view) session.view = view;
    const latest = latestView();
    translation.setValue(mapTranslation(latest.zoom === view.zoom ? latest : view, initial.center));
  });
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: event => event.nativeEvent.touches.length > 1,
    onMoveShouldSetPanResponder: (_event, state) => Math.abs(state.dx) + Math.abs(state.dy) > 3 || state.numberActiveTouches > 1,
    onPanResponderGrant: event => {
      session.interacted = true;
      const points = touchPoints(event);
      gesture.current = points.length === 1 && touchStart.current?.points.length === 1 ? touchStart.current : { view: latestView(), points };
      onInteraction?.(true);
    },
    onPanResponderStart: rebaseTouches,
    onPanResponderEnd: rebaseTouches,
    onPanResponderMove: event => {
      const touches = touchPoints(event), start = gesture.current;
      if (!touches.length) return;
      if (!start || touches.length !== start.points.length) { gesture.current = { view: latestView(), points: touches }; return; }
      let next: MapView;
      if (touches.length === 2) {
        next = pinchMapView(start.view, current.current.width, height, localMidpoint(start.points), localMidpoint(touches), distance(touches) / Math.max(1, distance(start.points)), true, 0);
      } else {
        const world = toWorldPixels(start.view.center, start.view.zoom);
        next = { zoom: start.view.zoom, center: fromWorldPixels({ x: world.x - touches[0].x + start.points[0].x, y: world.y - touches[0].y + start.points[0].y }, start.view.zoom) };
      }
      queueMove(next);
    },
    onPanResponderRelease: finishGesture,
    onPanResponderTerminate: finishGesture,
    onPanResponderTerminationRequest: () => false,
  }), [onInteraction, height, session]);
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null; pending.current = null; gesture.current = null; onInteraction?.(false);
  }, [onInteraction]);
  const center = toWorldPixels(initial.center, view.zoom);
  function changeView(next: MapView) { finishGesture(); session.interacted = true; session.view = next; live.current = { key, view: next }; setMoved(live.current); }
  const zoom = (delta: number) => { const latest = latestView(); changeView({ ...latest, zoom: Math.max(0, Math.min(19, latest.zoom + delta)) }); };
  const locationPoint = location && validCoordinates(location) ? toWorldPixels(location, view.zoom) : null;
  return <View style={{ flex: 1 }}>
    <View ref={mapRef} onLayout={({ nativeEvent: { layout } }) => { setWidth(layout.width); if (layout.height > 0) setHeight(layout.height); }}
      onTouchStart={event => {
        session.interacted = true;
        if (event.nativeEvent.touches.length === 1) {
          mapRef.current?.measureInWindow((x, y) => { origin.current = { x, y }; });
          touchStart.current = { view: latestView(), points: touchPoints(event) };
        }
        onInteraction?.(true);
      }}
      onTouchEnd={event => { if (!event.nativeEvent.touches.length) finishGesture(); }} onTouchCancel={finishGesture}
      style={{ flex: 1, overflow: "hidden", backgroundColor: colors.mapBackground }} {...responder.panHandlers}>
      <Animated.View pointerEvents="box-none" style={{ position: "absolute", left: scene.left, top: scene.top, width: scene.right - scene.left, height: scene.bottom - scene.top, transform: translation.getTranslateTransform() }}>
        <View pointerEvents="none" style={{ position: "absolute", inset: 0 }}>{scene.tiles.map(tile => <MapTile key={`${attempt}:${scene.zoom}:${tile.x}:${tile.y}`}
          url={`https://tile.openstreetmap.org/${scene.zoom}/${tile.x}/${tile.y}.png`}
          style={{ position: "absolute", left: tile.left - scene.left, top: tile.top - scene.top, width: scene.size, height: scene.size }} onError={tileFailed}/>)}
          {scheme === "dark" && <View pointerEvents="none" style={{ position: "absolute", inset: 0, backgroundColor: "#10271f55" }}/>}
        </View>
      {width > 0 && points.map(station => {
        const point = toWorldPixels(station, view.zoom), left = point.x - center.x + width / 2 - 22, top = point.y - center.y + height / 2 - 22;
        if (left < scene.left - 44 || left > scene.right || top < scene.top - 44 || top > scene.bottom) return null;
        const status = stationSummaryState(station, language);
        const selected = selectedId === station.id;
        return <Pressable key={station.id} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`${station.name}, ${stale ? (sq ? "gjendja e fundit: " : "last status: ") : ""}${status.text}. ${sq ? "Shiko detajet" : "View details"}`} onPress={() => onSelect(station)}
          style={{ position: "absolute", left: left - scene.left, top: top - scene.top, width: 44, height: 44, zIndex: selected ? 2 : 1, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: selected ? 44 : 38, height: selected ? 44 : 38, borderRadius: 14, borderBottomLeftRadius: 4,
            borderWidth: 3, borderColor: selected ? colors.lime : "white", backgroundColor: stale ? "#536b5e" : status.color,
            alignItems: "center", justifyContent: "center", elevation: 4, shadowColor: "#102e26", shadowOpacity: .3, shadowRadius: 4, shadowOffset: { width: 0, height: 3 } }}>
            <Text allowFontScaling={false} style={{ color: "white", fontSize: 23, fontWeight: "800" }}>ϟ</Text>
            <View style={{ position: "absolute", top: -8, right: -10, minWidth: 20, height: 20, paddingHorizontal: 3, borderRadius: 10, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" }}>
              <Text allowFontScaling={false} style={{ color: colors.text, fontSize: 12, fontWeight: "800" }}>{stale ? "…" : station.status === "Available" && status.count ? status.count : markerLabels[station.status] ?? "…"}</Text>
            </View>
          </View>
        </Pressable>;
      })}
      {width > 0 && locationPoint && <View pointerEvents="none" accessible accessibilityLabel={sq ? "Vendndodhja jote në hapje" : "Your location at opening"}
        style={{ position: "absolute", left: locationPoint.x - center.x + width / 2 - 12 - scene.left, top: locationPoint.y - center.y + height / 2 - 12 - scene.top, width: 24, height: 24, borderRadius: 12, borderWidth: 5, borderColor: "#83c8ff88", zIndex: 3, backgroundColor: "white", alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#087cf0" }}/>
      </View>}
      </Animated.View>
      <View style={{ position: "absolute", zIndex: 3, right: 10, top: 10, borderRadius: 14, overflow: "hidden", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>{([1, -1] as const).map(delta => <Pressable key={delta} accessibilityRole="button" accessibilityLabel={delta > 0 ? (sq ? "Afro hartën" : "Zoom in") : (sq ? "Largo hartën" : "Zoom out")} onPress={() => zoom(delta)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderTopWidth: delta < 0 ? 1 : 0, borderTopColor: colors.border }}><Text style={{ color: colors.text, fontSize: 24 }}>{delta > 0 ? "+" : "−"}</Text></Pressable>)}</View>
      <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Shfaq të gjitha pikat në hartë" : "Fit stations on map"} onPress={() => changeView(fitMobileMap(location ? [...points, location] : points, width, height))} style={{ position: "absolute", zIndex: 3, left: 10, bottom: 10, width: 44, height: 44, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" }}><Text style={{ fontSize: 27, color: colors.text }}>⤢</Text></Pressable>
      {locationPoint && location && <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Kthehu te vendndodhja fillestare" : "Center on initial location"}
        onPress={() => changeView({ center: location, zoom: 15 })}
        style={{ position: "absolute", left: 10, top: 10, zIndex: 4, borderRadius: 14, backgroundColor: colors.surface, width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
        <View style={{ borderRadius: 10, width: 20, height: 20, borderWidth: 2, borderColor: colors.info, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: 8, height: 8, backgroundColor: colors.info, borderRadius: 4 }}/>
        </View>
      </Pressable>}
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL("https://www.openstreetmap.org/copyright").catch(() => setFailed(true))} style={{ position: "absolute", zIndex: 3, right: 0, bottom: 0, minHeight: 44, maxWidth: "76%", paddingHorizontal: 8, justifyContent: "center", backgroundColor: colors.surface }}><Text style={{ color: colors.text, fontSize: 10 }}>© OpenStreetMap contributors</Text></Pressable>
    </View>
    {failed && <><Notice text={sq ? "Harta nuk u ngarkua plotësisht. Mund të përdorësh edhe listën e pikave." : "The map did not load completely. You can still use the station list."}/><Button secondary title={sq ? "Riprovo hartën" : "Retry map"} onPress={() => { setFailed(false); setAttempt(value => value + 1); }}/></>}
    {points.length !== stations.length && <Notice text={sq ? "Disa pika nuk kanë koordinata të vlefshme. Shikoji te Lista." : "Some stations have no valid coordinates. Find them in List."}/>}
  </View>;
}
