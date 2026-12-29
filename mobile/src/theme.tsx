import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Appearance, useColorScheme, View } from "react-native";

export type ThemePreference = "light" | "dark" | "auto";
type ThemeScheme = Exclude<ThemePreference, "auto">;

const preferenceKey = "evcharging.theme.v1";
const storageOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
// Light follows a calm map-first look; dark is a deep automotive cockpit with a lime signal accent.
const light = {
  background: "#eef3f0", surface: "#ffffff", text: "#0c2a21", muted: "#5a6e65", border: "#dfe7e2",
  soft: "#e7efea", green: "#0f6e4f", primary: "#0d3b2e", onPrimary: "#ffffff", strong: "#0d3b2e",
  forest: "#0b3328", onStrong: "#ffffff", onForest: "#b9d3c6", lime: "#c6f16a", onLime: "#0c2a21",
  danger: "#b3362a", dangerSurface: "#fdeeeb", dangerBorder: "#f0c9c1", info: "#1d5fc0",
  infoSurface: "#edf4ff", infoBorder: "#cfe0f8", infoMuted: "#48627e", chartBar: "#a9c8b8",
  mapBackground: "#e4ece5", loadingOverlay: "#eef3f0e8",
  elevated: "#ffffff", selection: "#ffffff", glass: "#ffffffeb", track: "#e2eae5", shadow: "#0b3328", accentText: "#0f6e4f",
  cockpit: "#0a1512", onCockpit: "#eaf4ee", cockpitMuted: "#8aa197", cockpitLine: "#1f2e29",
};
export type ThemeColors = typeof light;
const dark: ThemeColors = {
  background: "#070c0a", surface: "#111a17", text: "#ecf5f0", muted: "#8fa39a", border: "#22302b",
  soft: "#17231f", green: "#74dda3", primary: "#c6f16a", onPrimary: "#0b1a14", strong: "#1a2924",
  forest: "#0e1a16", onStrong: "#f2f8f4", onForest: "#9fb7ab", lime: "#c6f16a", onLime: "#0b1a14",
  danger: "#ff9d8c", dangerSurface: "#2c1714", dangerBorder: "#5c2d26", info: "#9ccaff",
  infoSurface: "#142636", infoBorder: "#2b4a63", infoMuted: "#b2cce2", chartBar: "#2d4239",
  mapBackground: "#16211d", loadingOverlay: "#070c0aeb",
  elevated: "#18231f", selection: "#2a3a34", glass: "#111a17eb", track: "#1e2b26", shadow: "#000000", accentText: "#c6f16a",
  cockpit: "#0a1210", onCockpit: "#eef6f1", cockpitMuted: "#7f978c", cockpitLine: "#1e2b26",
};
const palettes = { light, dark };

export function themedStyles<T>(create: (colors: ThemeColors) => T): Record<ThemeScheme, T> {
  return { light: create(light), dark: create(dark) };
}

type ThemeContextValue = {
  preference: ThemePreference;
  scheme: ThemeScheme;
  colors: ThemeColors;
  setPreference: (preference: ThemePreference) => Promise<void>;
};
const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyNativePreference(preference: ThemePreference) {
  // The React Native Appearance override also controls native dialogs. Auto releases it.
  Appearance.setColorScheme(preference === "auto" ? "unspecified" : preference);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const deviceScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference | null>(null);
  const scheme = preference === "dark" || (preference !== "light" && deviceScheme === "dark") ? "dark" : "light";

  useEffect(() => {
    let mounted = true;
    void SecureStore.getItemAsync(preferenceKey, storageOptions).catch(() => null).then(stored => {
      if (!mounted) return;
      const restored = stored === "light" || stored === "dark" ? stored : "auto";
      applyNativePreference(restored);
      setPreferenceState(restored);
    });
    return () => { mounted = false; };
  }, []);

  async function setPreference(next: ThemePreference) {
    if (next === preference) return;
    await SecureStore.setItemAsync(preferenceKey, next, storageOptions);
    applyNativePreference(next);
    setPreferenceState(next);
  }

  return preference === null
    ? <View style={{ flex: 1, backgroundColor: palettes[scheme].background }}/>
    : <ThemeContext.Provider value={{ preference, scheme, colors: palettes[scheme], setPreference }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("ThemeProvider is required.");
  return theme;
}
