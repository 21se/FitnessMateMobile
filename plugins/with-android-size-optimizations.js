const {
  withAppBuildGradle,
  withGradleProperties,
  withProjectBuildGradle,
} = require('expo/config-plugins');

const properties = {
  'android.enableMinifyInReleaseBuilds': 'true',
  'android.enableShrinkResourcesInReleaseBuilds': 'true',
  'android.enableBundleCompression': 'true',
  'expo.useLegacyPackaging': 'true',
  'expo.gif.enabled': 'false',
  'expo.webp.enabled': 'false',
  'expo.webp.animated': 'false',
};

module.exports = function withAndroidSizeOptimizations(config) {
  config = withGradleProperties(config, (config) => {
    config.modResults = config.modResults.filter(
      (item) => item.type !== 'property' || !Object.hasOwn(properties, item.key),
    );
    config.modResults.push(
      ...Object.entries(properties).map(([key, value]) => ({ type: 'property', key, value })),
    );
    return config;
  });

  config = withProjectBuildGradle(config, (config) => {
    // Disabling FTS builds SQLite from source; use the app's NDK instead of AGP's default.
    const sqliteNdkConfig = `subprojects { libraryProject ->
  if (libraryProject.name == "expo-sqlite") {
    libraryProject.plugins.withId("com.android.library") {
      libraryProject.android.ndkVersion = rootProject.ext.ndkVersion
    }
  }
}`;
    if (!config.modResults.contents.includes(sqliteNdkConfig)) {
      config.modResults.contents += `\n${sqliteNdkConfig}\n`;
    }
    return config;
  });

  return withAppBuildGradle(config, (config) => {
    // Keep library translations aligned with the two languages supported by the app.
    const locales = 'resourceConfigurations += ["en", "ru"]';
    if (!config.modResults.contents.includes(locales)) {
      config.modResults.contents = config.modResults.contents.replace(
        /defaultConfig\s*\{/,
        `$&\n        ${locales}`,
      );
    }
    config.modResults.contents = config.modResults.contents.replace(
      /getDefaultProguardFile\((["'])proguard-android\.txt\1\)/g,
      'getDefaultProguardFile("proguard-android-optimize.txt")',
    );
    return config;
  });
};
