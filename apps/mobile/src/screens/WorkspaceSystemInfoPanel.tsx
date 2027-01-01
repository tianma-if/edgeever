import type { InstanceHealth } from "@edgeever/client/mobile";
import {
  buildGitHubFeedbackUrl,
  formatClientDisplaySize,
  toDevicePixelScreenSize,
} from "@edgeever/shared/mobile-native";
import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import { useState } from "react";
import { Dimensions, PixelRatio, Platform, StyleSheet, View } from "react-native";
import {
  Activity,
  ActivityIndicator,
  Check,
  Cloud,
  Copy,
  ExternalLink,
  Info,
  MonitorSmartphone,
  RefreshCw,
} from "../components/icons";
import { Pressable, Text } from "../components/LocalizedText";
import { getMobileCatalog, useMobileLocale, type MobileLocale } from "../lib/mobile-locale";
import { resolveMobileThemeStyles, useMobileTheme, type MobileResolvedTheme } from "../lib/mobile-theme";
import { useMobileUpdate } from "../lib/mobile-update";
import { resolveMobileClientAheadNotice } from "../lib/mobile-system-info-notice";
import { formatMobileWebViewEngine } from "../lib/mobile-webview-info";
import type { MobileLocalePreference } from "../lib/preferences";
import type { loadMobileSyncQueueSummary } from "../lib/sync-queue";
import { getEdgeEverAndroidWebViewPackageInfo } from "../../modules/edgeever-keyboard";
import { getResolvedMobileLocale, isEnglishMobileLocale } from "./workspace-utils";

const MOBILE_APP_VERSION = Constants.expoConfig?.version ?? "0.1.2";

export type MobileInstanceDiagnostics = {
  health: InstanceHealth;
  latencyMs: number;
  version: string;
};

export type MobileSystemInfoItem = {
  fullWidth?: boolean;
  label: string;
  localOnly?: boolean;
  mono?: boolean;
  value: string;
  wide?: boolean;
};

export type MobileSystemInfoGroup = {
  columns: number;
  description: string;
  id: "cloud" | "client" | "connection";
  items: MobileSystemInfoItem[];
  notice?: string;
  title: string;
};

export type MobileSyncDiagnostics = Awaited<ReturnType<typeof loadMobileSyncQueueSummary>>;

const useMobileLocalePreference = () => useMobileLocale().preference;

const readMobileDeviceModel = () => {
  if (Platform.OS !== "android") return null;
  const { Brand, Manufacturer, Model } = Platform.constants;
  const model = typeof Model === "string" ? Model.trim() : "";
  const manufacturer = typeof Manufacturer === "string" && Manufacturer.trim()
    ? Manufacturer.trim()
    : typeof Brand === "string" ? Brand.trim() : "";
  if (!model) return manufacturer || null;
  if (!manufacturer || model.toLowerCase().startsWith(manufacturer.toLowerCase())) return model;
  return `${manufacturer} ${model}`;
};

const formatExecutionEnvironment = (environment: string | null | undefined, localePreference: MobileLocalePreference = "system") => {
  const locale = getResolvedMobileLocale(localePreference);

  switch (environment) {
    case "standalone":
      return getMobileCatalog(locale).mobile.settings.standaloneApp;
    case "storeClient":
      return getMobileCatalog(locale).mobile.settings.expoGo;
    case "bare":
      return getMobileCatalog(locale).mobile.settings.nativeApp;
    default:
      return environment || getMobileSystemInfoText(localePreference).unknown;
  }
};

/** Returns localized labels and messages for mobile system diagnostics. */
export const getMobileSystemInfoText = (localePreference: MobileLocalePreference) => {
  const { mobile, systemInfo } = getMobileCatalog(getResolvedMobileLocale(localePreference));
  return {
    ...mobile.systemInfo,
    client: systemInfo.client,
    clientAheadOfCloudInstance: systemInfo.clientAheadOfCloudInstance,
    clientAheadOfInstanceCloudflare: systemInfo.clientAheadOfInstanceByPlatform.cloudflare,
    clientAheadOfInstanceDocker: systemInfo.clientAheadOfInstanceByPlatform.docker,
    clientAheadOfInstanceUnknown: systemInfo.clientAheadOfInstanceByPlatform.unknown,
    clientDescription: systemInfo.clientSectionDescription,
    clientSection: systemInfo.clientSection,
    cloudDescription: systemInfo.cloudSectionDescription,
    cloudSection: systemInfo.cloudSection,
    connected: systemInfo.connectionConnected,
    connectionChecking: systemInfo.connectionChecking,
    connectionFailed: systemInfo.connectionFailed,
    connectionSection: systemInfo.connectionSection,
    containerImageSource: systemInfo.containerImageSource,
    imageBuiltAt: systemInfo.imageBuiltAt,
    databaseBackend: systemInfo.databaseBackend,
    databaseVersion: systemInfo.databaseMigration,
    deploymentPlatform: systemInfo.deploymentPlatform,
    deploymentVersionTime: systemInfo.deploymentVersionTime,
    deviceModel: systemInfo.deviceModel,
    existingAttachments: systemInfo.existingAttachments,
    failedSync: systemInfo.failedSync,
    installMode: systemInfo.installMode,
    instanceBuild: systemInfo.instanceBuild,
    instanceConnection: systemInfo.instanceConnection,
    instanceUrl: systemInfo.instanceUrl,
    instanceVersion: systemInfo.instanceVersion,
    language: systemInfo.language,
    mobileApp: systemInfo.clients.mobileApp,
    newUploadObjectStorage: systemInfo.newUploadObjectStorage,
    pendingSync: systemInfo.pendingSync,
    platform: systemInfo.os,
    requestLatency: systemInfo.requestLatency,
    screenResolution: systemInfo.screenResolution,
    screenResolutionValue: systemInfo.screenResolutionValue,
    timeZone: systemInfo.timeZone,
    title: systemInfo.title,
    unknown: systemInfo.unknown,
    version: systemInfo.version,
  };
};

const getMobileClientAheadNotice = (
  copy: ReturnType<typeof getMobileSystemInfoText>,
  diagnostics: {
    instance?: MobileInstanceDiagnostics;
    instanceUrl?: string;
    isCloudSession?: boolean;
  },
) => resolveMobileClientAheadNotice({
  clientVersion: MOBILE_APP_VERSION,
  copy,
  edition: diagnostics.instance?.health.edition,
  instanceUrl: diagnostics.instanceUrl,
  instanceVersion: diagnostics.instance?.version,
  isCloudSession: diagnostics.isCloudSession,
  runtime: diagnostics.instance?.health.runtime,
});

const getMobileDeploymentPlatform = (runtime: string | null | undefined, locale: MobileLocale) => {
  if (runtime === "cloudflare-workers") return "Cloudflare";
  if (runtime === "self-hosted-bun") return "Docker";
  return getMobileCatalog(locale).systemInfo.unknown;
};

const getMobileContainerImageSource = (source: string | null | undefined, locale: MobileLocale) => {
  switch (source) {
    case "official-ghcr": return "GitHub Container Registry (GHCR)";
    case "custom": return getMobileCatalog(locale).systemInfo.containerImageSources.custom;
    default: return getMobileCatalog(locale).systemInfo.unknown;
  }
};

const getMobileDatabaseBackend = (backend: string | null | undefined, unknown: string) => {
  if (backend === "d1") return "D1";
  if (backend === "sqlite") return "SQLite";
  return backend || unknown;
};

const getMobileObjectStorage = (health: InstanceHealth | undefined, locale: MobileLocale, unknown: string) => {
  if (health?.objectStorageProvider === "s3") return getMobileCatalog(locale).systemInfo.objectStorageBackends.external_s3;
  if (health?.objectStorageProvider !== "builtin") return unknown;
  switch (health.storage?.resources) {
    case "r2": return getMobileCatalog(locale).systemInfo.objectStorageBackends.builtin_r2;
    case "filesystem": return getMobileCatalog(locale).systemInfo.objectStorageBackends.builtin_filesystem;
    case "s3": return getMobileCatalog(locale).systemInfo.objectStorageBackends.builtin_s3;
    default: return unknown;
  }
};

/** Builds grouped cloud, client, and connection diagnostic rows for the system info view. */
export const getMobileSystemInfoGroups = (
  localePreference: MobileLocalePreference,
  diagnostics: {
    connectionState?: "checking" | "connected" | "failed";
    instance?: MobileInstanceDiagnostics;
    instanceUrl?: string;
    isCloudSession?: boolean;
    sync?: MobileSyncDiagnostics;
  } = {},
): MobileSystemInfoGroup[] => {
  const copy = getMobileSystemInfoText(localePreference);
  const resolvedLocale = getResolvedMobileLocale(localePreference);
  const platformName =
    Platform.OS === "android"
      ? "Android"
      : Platform.OS === "ios"
        ? "iOS"
        : Platform.OS === "macos"
          ? "macOS"
          : Platform.OS === "windows"
            ? "Windows"
            : Platform.OS;

  const instance = diagnostics.instance;
  const connectionValue = diagnostics.connectionState === "connected"
    ? copy.connected
    : diagnostics.connectionState === "failed"
      ? copy.connectionFailed
      : copy.connectionChecking;
  const pendingSync = diagnostics.sync
    ? diagnostics.sync.pending + diagnostics.sync.syncing
    : null;
  const failedSync = diagnostics.sync
    ? diagnostics.sync.error + diagnostics.sync.conflict
    : null;

  return [
    {
      columns: resolvedLocale === "zh-CN" ? 3 : 2,
      description: copy.cloudDescription,
      id: "cloud",
      notice: getMobileClientAheadNotice(copy, diagnostics),
      items: [
        ...(diagnostics.instanceUrl
          ? [{ fullWidth: true, label: copy.instanceUrl, localOnly: true, value: diagnostics.instanceUrl }]
          : []),
        { label: copy.instanceVersion, mono: true, value: instance?.version ? `v${instance.version.replace(/^v/, "")}` : copy.unknown },
        { label: copy.databaseVersion, mono: true, value: instance?.health.migration || copy.unknown },
        { label: copy.databaseBackend, value: getMobileDatabaseBackend(instance?.health.storage?.database, copy.unknown) },
        { label: copy.deploymentPlatform, value: getMobileDeploymentPlatform(instance?.health.runtime, resolvedLocale) },
        { label: copy.instanceBuild, mono: true, value: instance?.health.build || copy.unknown, wide: true },
        {
          label: copy.deploymentVersionTime,
          value: instance?.health.deploymentVersionCreatedAt && Number.isFinite(Date.parse(instance.health.deploymentVersionCreatedAt))
            ? new Intl.DateTimeFormat(resolvedLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(instance.health.deploymentVersionCreatedAt))
            : copy.unknown,
        },
        { fullWidth: true, label: copy.newUploadObjectStorage, value: getMobileObjectStorage(instance?.health, resolvedLocale, copy.unknown) },
        ...(instance?.health.objectStorageProvider === "s3"
          ? [{ fullWidth: true, label: copy.existingAttachments, value: copy.existingAttachmentsOriginalStorage }]
          : []),
        ...(instance?.health.runtime === "self-hosted-bun"
          ? [
              { fullWidth: true, label: copy.containerImageSource, value: getMobileContainerImageSource(instance.health.containerImageSource, resolvedLocale) },
              {
                label: copy.imageBuiltAt,
                value: instance.health.buildCreatedAt && Number.isFinite(Date.parse(instance.health.buildCreatedAt))
                  ? new Intl.DateTimeFormat(resolvedLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(instance.health.buildCreatedAt))
                  : copy.unknown,
              },
            ]
          : []),
      ],
      title: copy.cloudSection,
    },
    {
      columns: resolvedLocale === "zh-CN" ? 3 : 2,
      description: copy.clientDescription,
      id: "client",
      items: [
        { label: copy.version, mono: true, value: `v${MOBILE_APP_VERSION}` },
        { label: copy.build, value: __DEV__ ? copy.developmentBuild : copy.productionBuild },
        { label: copy.client, value: copy.mobileApp },
        { label: copy.platform, value: platformName },
        { label: copy.platformVersion, mono: true, value: Platform.OS === "android" ? `${Platform.constants.Release} (API ${Platform.Version})` : String(Platform.Version), wide: true },
        { label: copy.deviceModel, value: readMobileDeviceModel() || copy.unknown, wide: true },
        { label: copy.installMode, value: formatExecutionEnvironment(Constants.executionEnvironment, localePreference) },
        {
          fullWidth: true,
          label: copy.webViewEngine,
          mono: true,
          value: formatMobileWebViewEngine(
            Platform.OS === "android" ? getEdgeEverAndroidWebViewPackageInfo() : null,
            {
              followSystemLabel: copy.followSystem,
              platform: Platform.OS,
              unknownLabel: copy.unknown,
            },
          ),
        },
        {
          fullWidth: true,
          mono: true,
          label: copy.screenResolution,
          value: formatClientDisplaySize(toDevicePixelScreenSize({
            devicePixelRatio: PixelRatio.get(),
            screenHeight: Dimensions.get("screen").height,
            screenWidth: Dimensions.get("screen").width,
          }), copy.screenResolutionValue) || copy.unknown,
        },
        { fullWidth: true, label: copy.language, mono: true, value: localePreference === "system" ? `${resolvedLocale} (${copy.followSystem})` : resolvedLocale },
        { fullWidth: true, label: copy.timeZone, mono: true, value: Intl.DateTimeFormat().resolvedOptions().timeZone || copy.unknown },
      ],
      title: copy.clientSection,
    },
    {
      columns: 2,
      description: copy.connectionDescription,
      id: "connection",
      items: [
        { label: copy.instanceConnection, value: connectionValue },
        { label: copy.requestLatency, mono: true, value: instance ? `${instance.latencyMs} ms` : copy.unknown },
        { label: copy.pendingSync, mono: true, value: pendingSync === null ? copy.unknown : String(pendingSync) },
        { label: copy.failedSync, mono: true, value: failedSync === null ? copy.unknown : String(failedSync) },
      ],
      title: copy.connectionSection,
    },
  ];
};

/** Builds a prefilled GitHub issue URL containing non-local mobile diagnostics. */
export const buildMobileFeedbackUrl = (
  localePreference: MobileLocalePreference,
  diagnostics: Parameters<typeof getMobileSystemInfoGroups>[1] = {},
) => {
  const english = isEnglishMobileLocale(localePreference);
  const infoGroups = getMobileSystemInfoGroups(localePreference, diagnostics);

  return buildGitHubFeedbackUrl({
    contentHeading: english ? "Feedback" : "反馈内容",
    contentPrompt: english
      ? "Describe the problem, steps to reproduce it, or the feature you would like to see."
      : "请描述遇到的问题、复现步骤，或你希望增加的功能。",
    privacyNotice: english
      ? "GitHub Issues are public. Do not include passwords, tokens, instance URLs, or private note content."
      : "GitHub Issue 公开可见，请勿提交密码、Token、实例地址或私人笔记内容。",
    systemInfo: infoGroups.flatMap((group) => group.items
      .filter((item) => !item.localOnly)
      .map((item) => ({
        label: `${group.title} / ${item.label}`,
        value: item.value,
      }))),
    systemInfoHeading: english ? "System information" : "系统信息",
    systemInfoNotice: english
      ? "The following information was generated by EdgeEver to help diagnose the issue."
      : "以下信息由 EdgeEver 自动生成，可帮助定位问题。",
    titlePrefix: english ? "[Feedback] " : "[反馈] ",
    client: Platform.OS === "ios" ? "iOS" : "Android",
  });
};

const MobileSystemInfoSection = ({ group }: { group: MobileSystemInfoGroup }) => {
  return (
    <View style={localStyles.sysSectionBlock}>
      <View style={localStyles.sysSectionEyebrowRow}>
        {group.id === "cloud"
          ? <Cloud color="#525b66" size={14} />
          : group.id === "client"
            ? <MonitorSmartphone color="#525b66" size={14} />
            : <Activity color="#525b66" size={14} />}
        <Text style={localStyles.sysSectionEyebrow}>{group.title}</Text>
      </View>
      <View style={localStyles.sysSectionCard}>
        {group.notice ? (
          <View accessibilityLiveRegion="polite" style={localStyles.sysNoticeBanner}>
            <Info color="#525b66" size={14} />
            <Text style={localStyles.sysNoticeText}>{group.notice}</Text>
          </View>
        ) : null}
        {group.items.map((item, index) => {
          const stacked = Boolean(item.fullWidth || item.value.length > 28);
          return (
            <View key={item.label}>
              {index > 0 ? <View style={localStyles.sysRowDivider} /> : null}
              <View style={stacked ? localStyles.sysKvRowStacked : localStyles.sysKvRow}>
                <Text style={localStyles.sysKvLabel}>{item.label}</Text>
                <Text
                  selectable
                  style={[
                    stacked ? localStyles.sysKvValueStacked : localStyles.sysKvValue,
                    item.mono && localStyles.sysKvMono,
                  ]}
                >
                  {item.value}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
};

/** Displays mobile update controls, copyable diagnostics, and instance/client/sync sections. */
export const SystemInfoCard = ({
  connectionState,
  instance,
  instanceUrl,
  isCloudSession,
  sync,
}: {
  connectionState: "checking" | "connected" | "failed";
  instance?: MobileInstanceDiagnostics;
  instanceUrl?: string;
  isCloudSession?: boolean;
  sync?: MobileSyncDiagnostics;
}) => {
  const { resolvedTheme } = useMobileTheme();
  refreshSystemInfoStyles(resolvedTheme);
  const [copied, setCopied] = useState(false);
  const { checkForUpdate, hasUpdate, openUpdate, status, updateKind } = useMobileUpdate();
  const localePreference = useMobileLocalePreference();
  const locale = getResolvedMobileLocale(localePreference);
  const copy = getMobileSystemInfoText(localePreference);
  const infoGroups = getMobileSystemInfoGroups(localePreference, { connectionState, instance, instanceUrl, isCloudSession, sync });
  const checking = status === "checking";
  const downloading = status === "downloading";
  const checkLabel = checking
    ? getMobileCatalog(locale).mobile.update.checking
    : getMobileCatalog(locale).mobile.update.checkForUpdates;
  const openUpdateLabel = downloading
    ? getMobileCatalog(locale).mobile.update.downloading
    : status === "ready"
      ? getMobileCatalog(locale).mobile.update.restartToApply
      : updateKind === "ota"
        ? getMobileCatalog(locale).mobile.update.downloadUpdate
        : updateKind === "play"
          ? getMobileCatalog(locale).mobile.update.updateWithGooglePlay
          : copy.openUpdate;

  const copySystemInfo = async () => {
    await Clipboard.setStringAsync(infoGroups
      .map((group) => [group.title, ...group.items.map((item) => `${item.label}: ${item.value}`)].join("\n"))
      .join("\n\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <View style={localStyles.systemInfoContainer}>
      {hasUpdate ? (
        <Pressable
          accessibilityRole="button"
          disabled={downloading}
          onPress={() => void openUpdate()}
          style={({ pressed }) => [
            localStyles.systemPrimaryPill,
            downloading && localStyles.disabled,
            pressed && localStyles.pressed,
          ]}
        >
          {downloading
            ? <ActivityIndicator color="#ffffff" size="small" />
            : updateKind === "install"
              ? <ExternalLink color="#ffffff" size={16} />
              : <RefreshCw color="#ffffff" size={16} />}
          <Text style={localStyles.systemPrimaryPillText}>{openUpdateLabel}</Text>
        </Pressable>
      ) : null}
      <View style={localStyles.systemActionRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => void copySystemInfo()}
          style={({ pressed }) => [localStyles.systemActionPill, pressed && localStyles.pressed]}
        >
          {copied ? <Check color="#2a3037" size={15} /> : <Copy color="#363c44" size={15} />}
          <Text numberOfLines={1} style={localStyles.systemActionPillText}>
            {copied ? getMobileCatalog(locale).common.copied : getMobileCatalog(locale).systemInfo.copy}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={checking || downloading}
          onPress={() => void checkForUpdate()}
          style={({ pressed }) => [
            localStyles.systemActionPill,
            (checking || downloading) && localStyles.disabled,
            pressed && localStyles.pressed,
          ]}
        >
          {checking ? <ActivityIndicator color="#363c44" size="small" /> : <RefreshCw color="#363c44" size={15} />}
          <Text numberOfLines={1} style={localStyles.systemActionPillText}>{checkLabel}</Text>
        </Pressable>
      </View>
      {infoGroups.map((group) => <MobileSystemInfoSection group={group} key={group.id} />)}
    </View>
  );
};

const baseSystemInfoStyles = StyleSheet.create({
  systemInfoContainer: {
    gap: 16,
  },
  systemActionRow: {
    flexDirection: "row",
    gap: 10,
  },
  systemActionPill: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    flexDirection: "row",
    gap: 7,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 12,
  },
  systemActionPillText: {
    color: "#2a3037",
    fontSize: 13.5,
    fontWeight: "600",
  },
  systemPrimaryPill: {
    alignItems: "center",
    backgroundColor: "#45494e",
    borderRadius: 12,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: 16,
  },
  systemPrimaryPillText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
  sysSectionBlock: {
    gap: 8,
  },
  sysSectionEyebrowRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 6,
  },
  sysSectionEyebrow: {
    color: "#525b66",
    fontSize: 12,
    fontWeight: "700",
  },
  sysSectionCard: {
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  sysNoticeBanner: {
    alignItems: "flex-start",
    backgroundColor: "#f3f5f8",
    borderBottomColor: "#e2e8f0",
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  sysNoticeText: {
    color: "#525b66",
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  sysRowDivider: {
    backgroundColor: "#f1f5f9",
    height: 1,
    marginLeft: 16,
  },
  sysKvRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  sysKvRowStacked: {
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  sysKvLabel: {
    color: "#525b66",
    flexShrink: 0,
    fontSize: 13,
    fontWeight: "400",
  },
  sysKvValue: {
    color: "#2a3037",
    flex: 1,
    fontSize: 13.5,
    fontWeight: "600",
    textAlign: "right",
  },
  sysKvValueStacked: {
    color: "#2a3037",
    fontSize: 13.5,
    fontWeight: "600",
    lineHeight: 19,
  },
  sysKvMono: {
    fontVariant: ["tabular-nums"],
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.72,
  },
});

let localStyles = baseSystemInfoStyles;
let systemInfoStylesTheme: MobileResolvedTheme = "light";

const refreshSystemInfoStyles = (theme: MobileResolvedTheme) => {
  if (systemInfoStylesTheme !== theme) {
    localStyles = resolveMobileThemeStyles(baseSystemInfoStyles, theme);
    systemInfoStylesTheme = theme;
  }
};
