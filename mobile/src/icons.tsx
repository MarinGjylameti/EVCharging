import { View, type ViewStyle } from "react-native";

export type IconName = "pin" | "clock" | "user" | "bell" | "search" | "sliders" | "plus" | "minus" | "chevronRight" | "chevronLeft" | "chevronDown"
  | "close" | "bolt" | "car" | "battery" | "globe" | "contrast" | "lock" | "doc" | "logout" | "trash" | "locate" | "list" | "plug"
  | "calendar" | "chart" | "phone" | "grid" | "check" | "navigate" | "edit" | "map" | "users" | "tag" | "pulse";

type Part = ViewStyle;
const abs = (s: Part): Part => ({ position: "absolute", ...s });
const line = (left: number, top: number, width: number, height: number, c: string, extra: Part = {}): Part => abs({ left, top, width, height, borderRadius: Math.min(width, height) / 2, backgroundColor: c, ...extra });
const ring = (left: number, top: number, size: number, c: string, w = 2, extra: Part = {}): Part => abs({ left, top, width: size, height: size, borderRadius: size / 2, borderWidth: w, borderColor: c, ...extra });
const box = (left: number, top: number, width: number, height: number, c: string, radius = 3, extra: Part = {}): Part => abs({ left, top, width, height, borderRadius: radius, borderWidth: 2, borderColor: c, ...extra });
const chevron = (left: number, top: number, c: string, rotate: string, size = 9): Part => abs({ left, top, width: size, height: size, borderTopWidth: 2, borderRightWidth: 2, borderColor: c, borderTopRightRadius: 1.5, transform: [{ rotate }] });

function parts(name: IconName, c: string): Part[] {
  switch (name) {
    case "pin": return [abs({ left: 5, top: 2, width: 14, height: 14, borderWidth: 2, borderColor: c, borderTopLeftRadius: 7, borderTopRightRadius: 7, borderBottomLeftRadius: 7, borderBottomRightRadius: 1, transform: [{ rotate: "45deg" }] }), line(10, 7.5, 4, 4, c), line(7, 20.5, 10, 2, c)];
    case "map": return [abs({ left: 5, top: 2, width: 14, height: 14, borderWidth: 2, borderColor: c, borderTopLeftRadius: 7, borderTopRightRadius: 7, borderBottomLeftRadius: 7, borderBottomRightRadius: 1, transform: [{ rotate: "45deg" }] }), line(10, 7.5, 4, 4, c)];
    case "clock": return [ring(2, 2, 20, c), line(11, 6, 2, 7, c), line(11, 11, 6, 2, c)];
    case "user": return [ring(7.5, 2, 9, c), abs({ left: 3, top: 13, width: 18, height: 9, borderWidth: 2, borderColor: c, borderTopLeftRadius: 9, borderTopRightRadius: 9, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 })];
    case "users": return [ring(4, 3, 8, c), abs({ left: 1, top: 13, width: 14, height: 8, borderWidth: 2, borderColor: c, borderTopLeftRadius: 7, borderTopRightRadius: 7, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 }), ring(14, 4, 7, c), line(17, 13, 6, 2, c), line(21, 13, 2, 7, c)];
    case "bell": return [abs({ left: 4, top: 3, width: 16, height: 15, borderWidth: 2, borderBottomWidth: 0, borderColor: c, borderTopLeftRadius: 8, borderTopRightRadius: 8 }), line(2, 17, 20, 2, c), line(9.5, 20, 5, 2.5, c), line(11, 1, 2, 3, c)];
    case "search": return [ring(3, 3, 14, c), line(15, 17.5, 8, 2.4, c, { transform: [{ rotate: "45deg" }] })];
    case "sliders": return [line(3, 6, 18, 2, c), line(3, 12, 18, 2, c), line(3, 18, 18, 2, c), line(13, 3.5, 4, 7, c), line(6, 9.5, 4, 7, c), line(14, 15.5, 4, 7, c)];
    case "plus": return [line(4, 11, 16, 2, c), line(11, 4, 2, 16, c)];
    case "minus": return [line(4, 11, 16, 2, c)];
    case "check": return [abs({ left: 6, top: 4, width: 7, height: 13, borderBottomWidth: 2.4, borderRightWidth: 2.4, borderColor: c, transform: [{ rotate: "45deg" }] })];
    case "chevronRight": return [chevron(6.5, 7.5, c, "45deg")];
    case "chevronLeft": return [chevron(9, 7.5, c, "-135deg")];
    case "chevronDown": return [chevron(7.5, 5.5, c, "135deg")];
    case "close": return [line(3, 11, 18, 2.2, c, { transform: [{ rotate: "45deg" }] }), line(3, 11, 18, 2.2, c, { transform: [{ rotate: "-45deg" }] })];
    case "bolt": return [
      abs({ left: 5, top: 1, width: 0, height: 0, borderLeftWidth: 11, borderBottomWidth: 12, borderLeftColor: "transparent", borderBottomColor: c }),
      abs({ left: 8, top: 11, width: 0, height: 0, borderRightWidth: 11, borderTopWidth: 12, borderRightColor: "transparent", borderTopColor: c }),
      abs({ left: 5, top: 11, width: 14, height: 2.5, backgroundColor: c, transform: [{ skewX: "-30deg" }] }),
    ];
    case "car": return [abs({ left: 5.5, top: 5, width: 13, height: 8, borderWidth: 2, borderBottomWidth: 0, borderColor: c, borderTopLeftRadius: 5, borderTopRightRadius: 5 }), box(2, 11, 20, 7, c, 3), line(5, 17, 4, 5, c), line(15, 17, 4, 5, c)];
    case "battery": return [box(2, 6, 18, 12, c, 3), line(20.5, 10, 2.5, 4, c), abs({ left: 5, top: 9, width: 8, height: 6, borderRadius: 1, backgroundColor: c })];
    case "globe": return [ring(2, 2, 20, c), abs({ left: 7.5, top: 2, width: 9, height: 20, borderRadius: 10, borderWidth: 2, borderColor: c }), line(3, 11, 18, 2, c)];
    case "contrast": return [ring(2, 2, 20, c), abs({ left: 4, top: 4, width: 8, height: 16, borderTopLeftRadius: 8, borderBottomLeftRadius: 8, backgroundColor: c })];
    case "lock": return [abs({ left: 7, top: 2, width: 10, height: 11, borderWidth: 2, borderColor: c, borderTopLeftRadius: 5, borderTopRightRadius: 5, borderBottomWidth: 0 }), box(4, 10, 16, 12, c, 3), line(11, 14, 2, 4, c)];
    case "doc": return [box(4, 2, 16, 20, c, 3), line(8, 8, 8, 2, c), line(8, 12, 8, 2, c), line(8, 16, 5, 2, c)];
    case "logout": return [abs({ left: 3, top: 3, width: 11, height: 18, borderWidth: 2, borderRightWidth: 0, borderColor: c, borderTopLeftRadius: 3, borderBottomLeftRadius: 3 }), line(9, 11, 12, 2, c), chevron(13.5, 7.5, c, "45deg")];
    case "trash": return [line(3, 5, 18, 2, c), line(9, 2, 6, 2, c), abs({ left: 5.5, top: 7, width: 13, height: 15, borderWidth: 2, borderTopWidth: 0, borderColor: c, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 }), line(10, 10, 2, 8, c), line(13, 10, 2, 8, c)];
    case "locate": return [ring(5, 5, 14, c), line(10, 10, 4, 4, c), line(11, 1, 2, 4, c), line(11, 19, 2, 4, c), line(1, 11, 4, 2, c), line(19, 11, 4, 2, c)];
    case "navigate": return [abs({ left: 4, top: 3, width: 0, height: 0, borderLeftWidth: 8, borderRightWidth: 8, borderBottomWidth: 18, borderLeftColor: "transparent", borderRightColor: "transparent", borderBottomColor: c, transform: [{ rotate: "35deg" }] })];
    case "list": return [line(3, 5, 3, 3, c), line(8, 5.5, 13, 2, c), line(3, 11, 3, 3, c), line(8, 11.5, 13, 2, c), line(3, 17, 3, 3, c), line(8, 17.5, 13, 2, c)];
    case "plug": return [line(8, 2, 2, 6, c), line(14, 2, 2, 6, c), abs({ left: 5, top: 7, width: 14, height: 9, borderWidth: 2, borderColor: c, borderBottomLeftRadius: 7, borderBottomRightRadius: 7 }), line(11, 15, 2, 7, c)];
    case "calendar": return [box(3, 4, 18, 18, c, 4), line(3, 9, 18, 2, c), line(7, 2, 2, 5, c), line(15, 2, 2, 5, c)];
    case "chart": return [line(4, 12, 3, 10, c, { borderRadius: 1.5 }), line(10.5, 5, 3, 17, c, { borderRadius: 1.5 }), line(17, 9, 3, 13, c, { borderRadius: 1.5 })];
    case "phone": return [box(6, 2, 12, 20, c, 4), line(10, 18, 4, 2, c)];
    case "grid": return [box(3, 3, 8, 8, c, 2), box(13, 3, 8, 8, c, 2), box(3, 13, 8, 8, c, 2), box(13, 13, 8, 8, c, 2)];
    case "edit": return [line(5, 10.5, 16, 3.5, c, { borderRadius: 1, transform: [{ rotate: "-45deg" }] }), line(3, 20, 6, 2, c)];
    case "tag": return [abs({ left: 2, top: 6.5, width: 13, height: 11, borderWidth: 2, borderRightWidth: 0, borderColor: c, borderTopLeftRadius: 3, borderBottomLeftRadius: 3 }), abs({ left: 9.5, top: 7, width: 10, height: 10, borderTopWidth: 2, borderRightWidth: 2, borderColor: c, borderTopRightRadius: 2.5, transform: [{ rotate: "45deg" }] }), ring(5.5, 10.5, 3.5, c, 1.6)];
    case "pulse": return [line(2, 11, 5, 2, c), line(5, 7, 2, 9, c, { transform: [{ rotate: "20deg" }] }), line(9, 4, 2, 16, c, { transform: [{ rotate: "-12deg" }] }), line(13, 7, 2, 11, c, { transform: [{ rotate: "15deg" }] }), line(16, 11, 6, 2, c)];
  }
}

export function Icon({ name, size = 24, color }: { name: IconName; size?: number; color: string }) {
  const scale = size / 24;
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={{ width: size, height: size }}>
    <View style={{ position: "absolute", width: 24, height: 24, left: (size - 24) / 2, top: (size - 24) / 2, transform: [{ scale }] }}>
      {parts(name, color).map((style, index) => <View key={index} style={style}/>)}
    </View>
  </View>;
}
