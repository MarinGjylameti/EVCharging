const { AndroidConfig, withAndroidManifest, withAndroidStyles, withAppBuildGradle, withGradleProperties, withProjectBuildGradle } = require("expo/config-plugins");

module.exports = function withAndroidRelease(config) {
  config = withAndroidManifest(config, mod => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
    delete activity.$["android:screenOrientation"];
    return mod;
  });

  config = withAndroidStyles(config, mod => {
    const styles = mod.modResults.resources.style ??= [];
    const appTheme = styles.find(style => style.$.name === "AppTheme");
    // AppCompat supplies system appearance and the default colors of native dialogs.
    const parent = "Theme.AppCompat.DayNight.NoActionBar";
    if (appTheme) appTheme.$.parent = parent;
    else styles.push({ $: { name: "AppTheme", parent } });
    return mod;
  });

  config = withGradleProperties(config, mod => {
    for (const key of [
      "android.enableMinifyInReleaseBuilds",
      "android.enableShrinkResourcesInReleaseBuilds",
      "android.r8.optimizedResourceShrinking",
    ]) {
      AndroidConfig.BuildProperties.updateAndroidBuildProperty(mod.modResults, key, "true");
    }
    return mod;
  });

  config = withProjectBuildGradle(config, mod => {
    const androidGradlePlugin = /classpath\(['"]com\.android\.tools\.build:gradle(?::8\.12\.3)?['"]\)/;
    if (!androidGradlePlugin.test(mod.modResults.contents)) {
      throw new Error("Recheck the Android Gradle plugin patch after updating the Expo template.");
    }
    // The 8.12.3 patch ships the R8 metadata fix Play uses to read the DEX scores.
    mod.modResults.contents = mod.modResults.contents.replace(androidGradlePlugin, "classpath('com.android.tools.build:gradle:8.12.3')");
    return mod;
  });

  return withAppBuildGradle(config, mod => {
    const proguard = /getDefaultProguardFile\(['"]proguard-android(?:-optimize)?\.txt['"]\)/;
    const reactAndroid = 'implementation("com.facebook.react:react-android")';
    if (!proguard.test(mod.modResults.contents) || !mod.modResults.contents.includes(reactAndroid)) {
      throw new Error("Recheck R8 and Material dependencies after updating the Expo template.");
    }
    mod.modResults.contents = mod.modResults.contents.replace(proguard, 'getDefaultProguardFile("proguard-android-optimize.txt")');
    // Resolve the Material date picker and its Android 15 dialog fixes with the app's native dependencies.
    const material = 'implementation("com.google.android.material:material:1.14.0")';
    if (!mod.modResults.contents.includes(material)) {
      mod.modResults.contents = mod.modResults.contents.replace(reactAndroid, `${reactAndroid}\n    ${material}`);
    }
    return mod;
  });
};
