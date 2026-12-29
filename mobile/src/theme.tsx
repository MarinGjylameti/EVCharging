import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Appearance, useColorScheme, View } from "react-native";

export type ThemePreference = "light" | "dark" | "auto";
type ThemeScheme = Exclude<ThemePreference, "auto">;

const preferenceKey = "evcharging.theme.v1";
const storageOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const light = {
  background: "#f4f6ef", surface: "#ffffff", text: "#142d26", muted: "#4f665b", border: "#d7e2d5",
  soft: "#edf3e6", green: "#216548", primary: "#216548", onPrimary: "#ffffff", strong: "#142d26",
  forest: "#164538", onStrong: "#ffffff", onForest: "#d1e3d8", lime: "#d8f39d", onLime: "#142d26",
  danger: "#963525", dangerSurface: "#fff0ed", dangerBorder: "#e5c3b9", info: "#1758ad",
  infoSurface: "#edf5ff", infoBorder: "#cbdff8", infoMuted: "#48627e", chartBar: "#719b85",
  mapBackground: "#e5ebdf", loadingOverlay: "#f7f8f2e8",
};
export type ThemeColors = typeof light;
const dark: ThemeColors = {
  background: "#101a16", surface: "#17261f", text: "#edf5ed", muted: "#acc4b7", border: "#2e473c",
  soft: "#20362a", green: "#91d9af", primary: "#91d9af", onPrimary: "#102a20", strong: "#254a3b",
  forest: "#12392d", onStrong: "#f5fbf4", onForest: "#c6dfd0", lime: "#d8f39d", onLime: "#142d26",
  danger: "#ffb8a7", dangerSurface: "#3c2622", dangerBorder: "#70473f", info: "#a7d3ff",
  infoSurface: "#1a3142", infoBorder: "#34556d", infoMuted: "#bbd5e8", chartBar: "#527966",
  mapBackground: "#21362b", loadingOverlay: "#101a16eb",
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
