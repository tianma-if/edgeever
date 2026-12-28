import releaseSummary from "../../../release-summary.json";

declare const __EDGEEVER_INSTANCE_BUILD_ID__: string;
declare const __EDGEEVER_INSTANCE_APP_VERSION__: string;

const bundledBuildId = typeof __EDGEEVER_INSTANCE_BUILD_ID__ !== "undefined"
  ? __EDGEEVER_INSTANCE_BUILD_ID__
  : "";
const runtimeBuildId = typeof process !== "undefined"
  ? process.env.EDGE_EVER_BUILD_ID ?? process.env.GITHUB_SHA ?? ""
  : "";

const bundledAppVersion = typeof __EDGEEVER_INSTANCE_APP_VERSION__ !== "undefined"
  ? __EDGEEVER_INSTANCE_APP_VERSION__
  : "";
const runtimeAppVersion = typeof process !== "undefined"
  ? process.env.EDGE_EVER_APP_VERSION ?? ""
  : "";
const releaseSummaryAppVersion = typeof releaseSummary?.version === "string"
  ? releaseSummary.version
  : "";

export const INSTANCE_BUILD_ID = (bundledBuildId || runtimeBuildId).trim() || "unknown";
export const INSTANCE_APP_VERSION =
  (bundledAppVersion || runtimeAppVersion || releaseSummaryAppVersion).trim() || "unknown";
