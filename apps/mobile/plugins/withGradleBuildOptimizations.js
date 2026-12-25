const { createRunOncePlugin, withGradleProperties } = require("expo/config-plugins");

const PLUGIN_NAME = "withGradleBuildOptimizations";

const GRADLE_PROPERTIES = [
  ["org.gradle.caching", "true"],
  ["org.gradle.parallel", "true"],
];

function applyGradleBuildOptimizations(properties) {
  const nextProperties = [...properties];

  for (const [key, value] of GRADLE_PROPERTIES) {
    const existingIndex = nextProperties.findIndex(
      (item) => item.type === "property" && item.key === key,
    );
    if (existingIndex >= 0) {
      nextProperties[existingIndex] = { ...nextProperties[existingIndex], value };
    } else {
      nextProperties.push({ type: "property", key, value });
    }
  }

  return nextProperties;
}

/**
 * Enables Gradle's local build cache and parallel project execution in the
 * generated `android/gradle.properties` across CNG prebuilds.
 */
function withGradleBuildOptimizations(config) {
  return withGradleProperties(config, (exportedConfig) => {
    exportedConfig.modResults = applyGradleBuildOptimizations(exportedConfig.modResults);
    return exportedConfig;
  });
}

module.exports = createRunOncePlugin(withGradleBuildOptimizations, PLUGIN_NAME, "1.0.0");
module.exports.applyGradleBuildOptimizations = applyGradleBuildOptimizations;
