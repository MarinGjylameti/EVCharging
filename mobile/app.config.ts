import type { ExpoConfig } from "expo/config";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { version } from "./package.json";
import { buildEnvironment } from "./config/build-environment.cjs";
import { linkedProjectId } from "./config/project-link.cjs";

const environment = buildEnvironment(process.env, linkedProjectId());
const localHttp = !["preview", "preview-ui", "production"].includes(environment.profile) && environment.api.startsWith("http:");
const googleServices = process.env.GOOGLE_SERVICES_JSON || "./google-services.json";
const config: ExpoConfig = {
  name: "Green Charge", slug: "evcharging", version,
  platforms: ["ios", "android"], orientation: "portrait",
  scheme: "evcharging", icon: "./assets/icon.png",
  ios: {
    supportsTablet: true, bundleIdentifier: "al.evcharging.mobile", userInterfaceStyle: "automatic",
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSCameraUsageDescription: "Skano kodin QR të lidhësit të karikimit. / Scan the QR code on your charging connector.",
      ...(localHttp ? {
        NSAppTransportSecurity: { NSAllowsArbitraryLoads: true, NSAllowsLocalNetworking: true },
        NSLocalNetworkUsageDescription: "Lidhja me serverin lokal për provën e greencharge / Connect to the local greencharge test server.",
      } : {}),
    },
  },
  android: {
    package: "al.evcharging.mobile", softwareKeyboardLayoutMode: "resize",
    ...(existsSync(resolve(__dirname, googleServices)) ? { googleServicesFile: googleServices } : {}),
    adaptiveIcon: { foregroundImage: "./assets/adaptive-icon.png", backgroundColor: "#15372e" },
    blockedPermissions: ["android.permission.RECORD_AUDIO", "android.permission.CAMERA", "android.permission.ACCESS_BACKGROUND_LOCATION", "android.permission.FOREGROUND_SERVICE_LOCATION", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE"],
  },
  plugins: [
    "./config/with-android-release.cjs",
    "expo-secure-store", "expo-dev-client", "expo-sharing", "@react-native-community/datetimepicker",
    ["expo-location", {
      locationWhenInUsePermission: "greencharge përdor vendndodhjen për të treguar në hartë ku je dhe pikën më të afërt të karikimit. / Show your location and the nearest charging station.",
      locationAlwaysPermission: false, locationAlwaysAndWhenInUsePermission: false,
      motionUsagePermission: "Biblioteka e vendndodhjes mund të përdorë të dhënat e lëvizjes për të dalluar ecjen nga udhëtimi me makinë. GreenCharge nuk kërkon këtë qasje. / The location library can use motion data to tell whether you are walking or driving. GreenCharge does not request this access.",
      isIosBackgroundLocationEnabled: false, isAndroidBackgroundLocationEnabled: false, isAndroidForegroundServiceEnabled: false,
    }],
    ["expo-splash-screen", { image: "./assets/splash-mark.png", imageWidth: 160, resizeMode: "contain", backgroundColor: "#15372e" }],
    ["expo-notifications", { icon: "./assets/notification-icon.png", color: "#226947", defaultChannel: "charging" }],
  ],
  extra: { pushEnabled: environment.pushEnabled, eas: { ...(environment.projectId ? { projectId: environment.projectId } : {}) } },
};
export default config;
