import { useMemo, useRef, useState } from "react";
import { Alert, Animated, PanResponder, StyleSheet, Text, View } from "react-native";
import type { Language } from "../../contracts/account";

const thumbSize = 52;
const inset = 6;

export function SwipeToStop({ language, disabled, onStop }: { language: Language; disabled: boolean; onStop: () => void }) {
  const sq = language === "sq";
  const [position] = useState(() => new Animated.Value(0));
  const trackWidth = useRef(0);
  const action = useRef({ disabled, onStop });
  action.current = { disabled, onStop };

  const gesture = useMemo(() => {
    const travel = () => Math.max(0, trackWidth.current - thumbSize - inset * 2);
    const reset = () => Animated.timing(position, { toValue: 0, duration: 150, useNativeDriver: true }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy, numberActiveTouches }) =>
        !action.current.disabled && numberActiveTouches === 1 && dx > 8 && dx > Math.abs(dy) * 1.5,
      onPanResponderGrant: () => position.stopAnimation(),
      onPanResponderMove: (_, { dx }) => position.setValue(Math.max(0, Math.min(dx, travel()))),
      onPanResponderRelease: (_, { dx, dy }) => {
        const distance = travel();
        reset();
        if (!action.current.disabled && distance >= 44 && dx >= distance - 8 && dx > Math.abs(dy) * 1.5) action.current.onStop();
      },
      onPanResponderTerminate: reset,
    });
  }, [position]);

  function confirmAccessibleStop() {
    if (action.current.disabled) return;
    Alert.alert(sq ? "Ta ndalosh karikimin?" : "Stop charging?", undefined, [
      { text: sq ? "Anulo" : "Cancel", style: "cancel" },
      { text: sq ? "Ndalo" : "Stop", style: "destructive", onPress: () => {
        if (!action.current.disabled) action.current.onStop();
      } },
    ]);
  }

  const label = sq ? "Rrëshqit për të ndalur" : "Slide to stop charging";
  return <View accessible accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    accessibilityActions={disabled ? [] : [{ name: "activate", label: sq ? "Konfirmo ndalimin" : "Confirm stop" }]}
    onAccessibilityAction={event => { if (event.nativeEvent.actionName === "activate") confirmAccessibleStop(); }}
    onLayout={event => { trackWidth.current = event.nativeEvent.layout.width; }}
    style={[layout.track, disabled && { opacity: .6 }]}>
    <View style={layout.labelRow}><Text style={layout.label}>{label}</Text><Text accessible={false} style={layout.hint}>›››</Text></View>
    <Animated.View accessible={false} {...gesture.panHandlers} style={[layout.thumb, { transform: [{ translateX: position }] }]}>
      <View style={layout.stopSquare}/>
    </Animated.View>
  </View>;
}

const layout = StyleSheet.create({
  track: { minHeight: thumbSize + inset * 2, justifyContent: "center", borderWidth: 1, borderColor: "#ff6b5a3d", borderRadius: (thumbSize + inset * 2) / 2, backgroundColor: "#ff5a4a17", paddingVertical: 12, paddingLeft: thumbSize + inset * 2 + 4, paddingRight: 16 },
  labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  label: { color: "#ffd9d2", fontSize: 15, fontWeight: "700", textAlign: "center", flexShrink: 1 },
  hint: { color: "#ff8f80", fontSize: 18, fontWeight: "700", letterSpacing: -2 },
  thumb: { position: "absolute", left: inset, width: thumbSize, height: thumbSize, borderRadius: thumbSize / 2, justifyContent: "center", alignItems: "center", backgroundColor: "#ff5f4d",
    shadowColor: "#ff5f4d", shadowOpacity: .5, shadowRadius: 12, shadowOffset: { width: 0, height: 2 }, elevation: 6 },
  stopSquare: { width: 16, height: 16, borderRadius: 4, backgroundColor: "#ffffff" },
});
