const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// The DOM editor ships the same offline WOFF2 card fonts as the Web client.
config.resolver.assetExts = [...new Set([...config.resolver.assetExts, "woff2"])];

// Reanimated and Worklets are only pulled in as transitive peers of expo-router's
// unused drawer dependency and excluded from native autolinking. Return an empty
// module so gesture-handler falls back cleanly without bundling their JS runtime.
const excludedModules = new Set(["react-native-reanimated", "react-native-worklets"]);
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const pkgName = moduleName.startsWith("@")
    ? moduleName.split("/").slice(0, 2).join("/")
    : moduleName.split("/")[0];
  if (excludedModules.has(pkgName)) {
    return { type: "empty" };
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
