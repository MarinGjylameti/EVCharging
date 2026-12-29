import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Animated, Linking, PanResponder, Pressable, Text, View, type GestureResponderEvent } from "react-native";
import type { Language, Station } from "../../contracts/account";
import { fromWorldPixels, pinchMapView, toWorldPixels, validCoordinates, type Coordinates, type MapView, type WorldPoint } from "../../shared/map-geometry";
import { mapScene, mapTranslation } from "./map-scene";
import { fitMobileMap, initialMapView, type MapSession } from "./map-camera";
import { stationSummaryState } from "./station-data";
import { MapTile } from "./MapTile";
import { Button, Icon, Notice, useUI } from "./ui";

const markerLabels: Record<Station["status"], string> = {
  Available: "✓", Charging: "ϟ", Occupied: "−", Unknown: "…", OutOfService: "×", Maintenance: "Ⅱ",
};
type Gesture = { view: MapView; points: WorldPoint[] };
const midpoint = (points: WorldPoint[]) => ({ x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 });
const distance = (points: WorldPoint[]) => Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);

function ExpandIcon({ inward, color }: { inward: boolean; color: string }) {
  // Four corner brackets: outward to enlarge, inward to reduce the map.
  const corner = (top: boolean, left: boolean) => {
    const edge = inward ? !top : top, side = inward ? !left : left, inset = inward ? 3 : 0;
    return <View key={`${top}${left}`} style={{ position: "absolute", width: 7, height: 7, borderColor: color,
      top: top ? inset : undefined, bottom: top ? undefined : inset, left: left ? inset : undefined, right: left ? undefined : inset,
      borderTopWidth: edge ? 2 : 0, borderBottomWidth: edge ? 0 : 2, borderLeftWidth: side ? 2 : 0, borderRightWidth: side ? 0 : 2 }}/>;
  };
  return <View accessible={false} style={{ width: 18, height: 18 }}>{[true, false].flatMap(top => [true, false].map(left => corner(top, left)))}</View>;
}

export function StationMap({ stations, language, stale, selectedId, onSelect, onInteraction, mapSession, location, expanded = false, onToggleExpand, topInset = 12 }: {
  stations: Station[]; language: Language; stale: boolean; selectedId?: string; onSelect: (station: Station) => void; onInteraction?: (active: boolean) => void;
  mapSession?: MapSession; location?: Coordinates | null; expanded?: boolean; onToggleExpand?: () => void; topInset?: number;
}) {
  const { colors, scheme } = useUI();
  const floating = { shadowColor: "#0b3328", shadowOpacity: .16, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 5 };
  const sq = language === "sq", mapRef = useRef<ComponentRef<typeof View>>(null), origin = useRef({ x: 0, y: 0 });
  const localSession = useRef<MapSession>({}), session = mapSession ?? localSession.current;
  const [height, setHeight] = useState(360);
  const [width, setWidth] = useState(0), [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
  const tileFailed = useCallback(() => setFailed(true), []);
  const points = useMemo(() => stations.filter(validCoordinates), [stations]);
  const key = useMemo(() => `${width}:${height}:${points.map(point => `${point.id}:${point.latitude}:${point.longitude}`).join(";")}`, [width, height, points]);
  // Gesture frames change the camera, not its initial fit or nearest station.
  // Floating search controls cover the top of the map, so fits use the visible area below them.
  const occluded = Math.max(0, topInset - 12);
  const belowControls = useCallback((fit: MapView) => {
    if (!occluded) return fit;
    const point = toWorldPixels(fit.center, fit.zoom);
    return { ...fit, center: fromWorldPixels({ x: point.x, y: point.y - occluded / 2 }, fit.zoom) };
  }, [occluded]);
  const initial = useMemo(() => belowControls(initialMapView(points, location, width, height - occluded)), [points, location, width, height, occluded, belowControls]);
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
        const point = toWorldPixels(station, view.zoom), left = point.x - center.x + width / 2 - 22, top = point.y - center.y + height / 2 - 50;
        if (left < scene.left - 44 || left > scene.right || top < scene.top - 52 || top > scene.bottom) return null;
        const status = stationSummaryState(station, language);
        const selected = selectedId === station.id;
        const size = selected ? 44 : 36, fill = stale ? "#536b5e" : status.color;
        return <Pressable key={station.id} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`${station.name}, ${stale ? (sq ? "gjendja e fundit: " : "last status: ") : ""}${status.text}. ${sq ? "Shiko detajet" : "View details"}`} onPress={() => onSelect(station)}
          style={{ position: "absolute", left: left - scene.left, top: top - scene.top, width: 44, height: 54, zIndex: selected ? 2 : 1, alignItems: "center", justifyContent: "flex-end" }}>
          <View style={{ position: "absolute", bottom: 0, width: selected ? 22 : 14, height: selected ? 8 : 6, borderRadius: 6, backgroundColor: selected ? fill + "55" : "#0b332833" }}/>
          <View style={{ width: size, height: size, marginBottom: selected ? 6 : 5, borderRadius: size / 2, borderBottomLeftRadius: 4, transform: [{ rotate: "-45deg" }],
            borderWidth: selected ? 3.5 : 2.5, borderColor: selected ? colors.lime : "white", backgroundColor: fill,
            alignItems: "center", justifyContent: "center", elevation: selected ? 8 : 4, shadowColor: "#0b3328", shadowOpacity: selected ? .4 : .28, shadowRadius: selected ? 8 : 4, shadowOffset: { width: 0, height: 3 } }}>
            <Text allowFontScaling={false} style={{ color: "white", fontSize: selected ? 22 : 18, fontWeight: "800", transform: [{ rotate: "45deg" }] }}>ϟ</Text>
          </View>
          <View style={{ position: "absolute", top: selected ? -6 : 2, right: selected ? -8 : -4, minWidth: 22, height: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: colors.cockpit, borderWidth: 1.5, borderColor: "white", alignItems: "center", justifyContent: "center" }}>
            <Text allowFontScaling={false} style={{ color: colors.onCockpit, fontSize: 11, fontWeight: "800" }}>{stale ? "…" : station.status === "Available" && status.count ? status.count : markerLabels[station.status] ?? "…"}</Text>
          </View>
        </Pressable>;
      })}
      {width > 0 && locationPoint && <View pointerEvents="none" accessible accessibilityLabel={sq ? "Vendndodhja jote në hapje" : "Your location at opening"}
        style={{ position: "absolute", left: locationPoint.x - center.x + width / 2 - 14 - scene.left, top: locationPoint.y - center.y + height / 2 - 14 - scene.top, width: 28, height: 28, borderRadius: 14, borderWidth: 6, borderColor: "#3d8bff40", zIndex: 3, backgroundColor: "white", alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: "#1f74ff" }}/>
      </View>}
      </Animated.View>
      <View style={[floating, { position: "absolute", zIndex: 3, right: 12, top: topInset, borderRadius: 22, backgroundColor: colors.elevated }]}>{([1, -1] as const).map(delta => <Pressable key={delta} accessibilityRole="button" accessibilityLabel={delta > 0 ? (sq ? "Afro hartën" : "Zoom in") : (sq ? "Largo hartën" : "Zoom out")} onPress={() => zoom(delta)} style={({ pressed }) => ({ width: 44, height: 46, alignItems: "center", justifyContent: "center", opacity: pressed ? .5 : 1 })}><Icon name={delta > 0 ? "plus" : "minus"} size={20} color={colors.text}/></Pressable>)}</View>
      {onToggleExpand && <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onToggleExpand}
        accessibilityLabel={expanded ? (sq ? "Zvogëlo hartën dhe shfaq listën" : "Reduce map and show list") : (sq ? "Zmadho hartën" : "Expand map")}
        style={({ pressed }) => [floating, { position: "absolute", zIndex: 3, right: 12, top: topInset + 104, width: 44, height: 44, borderRadius: 22, backgroundColor: pressed ? colors.soft : colors.elevated, alignItems: "center", justifyContent: "center" }]}>
        <ExpandIcon inward={expanded} color={colors.text}/>
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Shfaq të gjitha pikat në hartë" : "Fit stations on map"} onPress={() => changeView(belowControls(fitMobileMap(location ? [...points, location] : points, width, height - occluded)))} style={({ pressed }) => [floating, { position: "absolute", zIndex: 3, left: 12, bottom: 12, width: 44, height: 44, borderRadius: 22, backgroundColor: colors.elevated, alignItems: "center", justifyContent: "center", opacity: pressed ? .6 : 1 }]}><Icon name="grid" size={19} color={colors.text}/></Pressable>
      {locationPoint && location && <Pressable accessibilityRole="button" accessibilityLabel={sq ? "Kthehu te vendndodhja fillestare" : "Center on initial location"}
        onPress={() => changeView({ center: location, zoom: 15 })}
        style={({ pressed }) => [floating, { position: "absolute", left: 64, bottom: 12, zIndex: 4, borderRadius: 22, backgroundColor: colors.elevated, width: 44, height: 44, alignItems: "center", justifyContent: "center", opacity: pressed ? .6 : 1 }]}>
        <Icon name="locate" size={20} color={colors.info}/>
      </Pressable>}
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL("https://www.openstreetmap.org/copyright").catch(() => setFailed(true))} style={{ position: "absolute", zIndex: 3, right: 0, bottom: 0, minHeight: 44, maxWidth: "70%", paddingHorizontal: 10, paddingTop: 20, justifyContent: "flex-end", paddingBottom: 6 }}><Text style={{ color: colors.text, fontSize: 10, backgroundColor: colors.glass, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: "hidden" }}>© OpenStreetMap contributors</Text></Pressable>
    </View>
    {failed && <><Notice text={sq ? "Harta nuk u ngarkua plotësisht. Mund të përdorësh edhe listën e pikave." : "The map did not load completely. You can still use the station list."}/><Button secondary title={sq ? "Riprovo hartën" : "Retry map"} onPress={() => { setFailed(false); setAttempt(value => value + 1); }}/></>}
    {points.length !== stations.length && <Notice text={sq ? "Disa pika nuk kanë koordinata të vlefshme. Shikoji te Lista." : "Some stations have no valid coordinates. Find them in List."}/>}
  </View>;
}
