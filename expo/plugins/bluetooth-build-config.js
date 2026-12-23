const { withProjectBuildGradle } = require("expo/config-plugins");

const MARK = "// beanzpos: BuildConfig for react-native-bluetooth-classic";

// react-native-bluetooth-classic imports its own BuildConfig class, which the
// Android Gradle Plugin no longer generates for libraries unless asked to.
const BLOCK = `
${MARK}
subprojects { sub ->
    if (sub.name == "react-native-bluetooth-classic") {
        sub.plugins.withId("com.android.library") {
            sub.android.buildFeatures.buildConfig = true
        }
    }
}
`;

/** Turns BuildConfig generation on for the Bluetooth printer library only. */
module.exports = function withBluetoothBuildConfig(config) {
  return withProjectBuildGradle(config, (config) => {
    if (config.modResults.language !== "groovy") {
      throw new Error("bluetooth-build-config expects a Groovy android/build.gradle");
    }
    if (!config.modResults.contents.includes(MARK)) {
      config.modResults.contents += BLOCK;
    }
    return config;
  });
};
