import { useMemo, useRef, useState } from "react";
import { Alert, Animated, PanResponder, StyleSheet, Text, View } from "react-native";
import type { Language } from "../../contracts/account";

const thumbSize = 48;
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
    <Text style={layout.label}>{label}</Text>
    <Animated.View accessible={false} {...gesture.panHandlers} style={[layout.thumb, { transform: [{ translateX: position }] }]}>
      <Text accessible={false} style={layout.arrow}>→</Text>
    </Animated.View>
  </View>;
}

const layout = StyleSheet.create({
  track: { minHeight: thumbSize + inset * 2, justifyContent: "center", borderWidth: 1, borderColor: "#714a43", borderRadius: 21, backgroundColor: "#362724", paddingVertical: 12, paddingLeft: 62, paddingRight: 10 },
  label: { color: "#ffe5df", fontSize: 14, fontWeight: "700", textAlign: "center" },
  thumb: { position: "absolute", left: inset, width: thumbSize, height: thumbSize, borderRadius: 15, justifyContent: "center", alignItems: "center", backgroundColor: "#ffc1ad" },
  arrow: { color: "#512b23", fontSize: 25, fontWeight: "700" },
});
