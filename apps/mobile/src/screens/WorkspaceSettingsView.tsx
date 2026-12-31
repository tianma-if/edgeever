import type { Notebook, StartupNotebookPreference } from "@edgeever/shared/mobile-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import { fetch as expoFetch } from "expo/fetch";
import type { InstanceHealth } from "@edgeever/client/mobile";
import { buildGitHubFeedbackUrl, formatClientDisplaySize, isClientAheadOfInstance, toDevicePixelScreenSize, type AuthUser } from "@edgeever/shared/mobile-native";
import { useQuery } from "@tanstack/react-query";
import { AppState, BackHandler, Dimensions, Image, KeyboardAvoidingView, Linking, PixelRatio, Platform, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Activity, ActivityIndicator, Check, ChevronLeft, ChevronRight, Cloud, Copy, ExternalLink, Info, MessageSquare, MonitorSmartphone, Moon, RefreshCw, ShieldCheck, SlidersHorizontal, Sun, UserRound } from "../components/icons";
import { Pressable, Text } from "../components/LocalizedText";
import { MobileLegalNoticeCard } from "../components/MobileLegalNoticeCard";
import { useMobileLocale, getMobileCatalog, type MobileLocale } from "../lib/mobile-locale";
import { resolveMobileThemeStyles, useMobileTheme, type MobileResolvedTheme } from "../lib/mobile-theme";
import { useMobileUpdate } from "../lib/mobile-update";
import type { MobileLocalePreference } from "../lib/preferences";
import { useSession } from "../lib/session";
import { loadMobileSyncQueueSummary } from "../lib/sync-queue";
import {
  fetchMobileCloudAccountStatus,
  isCloudMobileSession,
  resolveMobileAvatarInitials,
  resolveMobileCloudPlanSummary,
  resolveSafeMobileAvatarUrl,
} from "../lib/mobile-cloud-account";
import { AccountSecurityPanel } from "./AccountSecurityModal";
import {
  CloudAccountSettingsPanel,
  formatMobileCloudPlanDisplay,
  getMobileCloudAccountTabLabel,
  mobileCloudAccountStatusQueryKey,
} from "./CloudAccountSettingsPanel";
import { GeneralSettingsPanel } from "./GeneralSettingsPanel";
import { getResolvedMobileLocale, isEnglishMobileLocale } from "./workspace-utils";
import { styles } from "./workspace-styles";

const useMobileLocalePreference = () => useMobileLocale().preference;

const MOBILE_APP_VERSION = Constants.expoConfig?.version ?? "0.1.2";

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

const formatExecutionEnvironment = (environment: string | null | undefined, localePreference: MobileLocaleMode = "system") => {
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
type SettingsTab = "general" | "account" | "system";
export type MobileLocaleMode = MobileLocalePreference;

type MobileInstanceDiagnostics = {
  health: InstanceHealth;
  latencyMs: number;
  version: string;
};

type MobileSystemInfoItem = {
  fullWidth?: boolean;
  label: string;
  localOnly?: boolean;
  mono?: boolean;
  value: string;
  wide?: boolean;
};

type MobileSystemInfoGroup = {
  columns: number;
  description: string;
  id: "cloud" | "client" | "connection";
  items: MobileSystemInfoItem[];
  notice?: string;
  title: string;
};

type MobileSyncDiagnostics = Awaited<ReturnType<typeof loadMobileSyncQueueSummary>>;

/** Gap kept between the focused input and the top of the keyboard. */
const KEYBOARD_CLEARANCE = 16;

export const SettingsView = ({
  clipboardUrlDetectionEnabled,
  currentUser,
  imageCompressionEnabled,
  localePreference,
  onClipboardUrlDetectionChange,
  onClose,
  onImageCompressionChange,
  onLocalePreferenceChange,
  onShowDescendantNotesChange,
  onSignOut,
  onSubpageChange,
  onTapBodyToEditChange,
  showDescendantNotes,
  showDescendantNotesSaveFailed,
  startupNotebook,
  tapBodyToEditEnabled,
}: {
  clipboardUrlDetectionEnabled: boolean;
  currentUser: AuthUser | null;
  imageCompressionEnabled: boolean;
  localePreference: MobileLocaleMode;
  onClipboardUrlDetectionChange: (enabled: boolean) => void;
  onClose: () => void;
  onImageCompressionChange: (enabled: boolean) => void;
  onLocalePreferenceChange: (locale: MobileLocaleMode) => void;
  onShowDescendantNotesChange: (enabled: boolean) => void;
  onSignOut: () => void;
  onSubpageChange?: (inSubpage: boolean) => void;
  onTapBodyToEditChange: (enabled: boolean) => void;
  showDescendantNotes: boolean;
  showDescendantNotesSaveFailed: boolean;
  startupNotebook: {
    preference: StartupNotebookPreference | null;
    notebooks: Notebook[] | undefined;
    onChange: (preference: StartupNotebookPreference) => void;
    saveFailed: boolean;
    saving: boolean;
  };
  tapBodyToEditEnabled: boolean;
}) => {
  const { resolvedTheme, toggleTheme } = useMobileTheme();
  refreshSettingsLocalStyles(resolvedTheme);
  const { resolvedLocale, translate } = useMobileLocale();
  const { hasUpdate } = useMobileUpdate();
  const { client, refreshSession, session } = useSession();
  const [activeTab, setActiveTab] = useState<SettingsTab | null>(null);
  const settingsRootRef = useRef<View>(null);
  const onSubpageChangeRef = useRef(onSubpageChange);
  onSubpageChangeRef.current = onSubpageChange;
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [cloudAccountEmail, setCloudAccountEmail] = useState<string | null>(null);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const appStateRef = useRef(AppState.currentState);
  const isCloudSession = isCloudMobileSession(session);
  const cloudStatusQuery = useQuery({
    queryKey: mobileCloudAccountStatusQueryKey(session?.baseUrl),
    queryFn: () =>
      fetchMobileCloudAccountStatus({
        baseUrl: session!.baseUrl,
        token: session!.token,
        fetchImpl: expoFetch as typeof fetch,
      }),
    // Never auto-fetch `/_cloud/billing/status` on the root Me screen; rely on
    // `session.cloud` + `X-EdgeEver-Cloud-Entitlement` sync, and fetch on pull-to-refresh
    // or reuse cache populated by the Account & plan subpage.
    enabled: false,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  const effectiveCloudEmail = cloudAccountEmail || cloudStatusQuery.data?.account.email || null;
  const avatarUrl = resolveSafeMobileAvatarUrl(currentUser?.avatarUrl);
  const avatarInitials = resolveMobileAvatarInitials(currentUser, effectiveCloudEmail);
  const settingsIconColor = resolvedTheme === "dark" ? "#dddddf" : "#363c44";
  const syncQueueScope = session?.baseUrl ?? "";

  useEffect(() => {
    onSubpageChange?.(activeTab !== null);
  }, [activeTab, onSubpageChange]);

  useEffect(() => () => {
    onSubpageChangeRef.current?.(false);
  }, []);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [avatarUrl]);

  useEffect(() => {
    setCloudAccountEmail(null);
  }, [session?.baseUrl, session?.token]);

  useEffect(() => {
    if (!isCloudSession) return;
    const subscription = AppState.addEventListener("change", (nextState) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;
      if (previousState !== "active" && nextState === "active") {
        void Promise.all([refreshSession(), cloudStatusQuery.refetch()]);
      }
    });
    return () => subscription.remove();
  }, [cloudStatusQuery.refetch, isCloudSession, refreshSession]);

  const canPullToRefresh =
    activeTab === "system"
    || (isCloudSession && (activeTab === null || activeTab === "account"));

  const handleRefresh = async () => {
    if (!canPullToRefresh || isRefreshing) return;
    setIsRefreshing(true);
    try {
      if (activeTab === "system") {
        await Promise.all([
          client ? instanceDiagnosticsQuery.refetch() : Promise.resolve(),
          session ? syncDiagnosticsQuery.refetch() : Promise.resolve(),
        ]);
      } else if (isCloudSession) {
        await Promise.all([
          refreshSession(),
          cloudStatusQuery.refetch(),
        ]);
      }
    } finally {
      setIsRefreshing(false);
    }
  };
  const instanceDiagnosticsQuery = useQuery({
    queryKey: ["mobile", "system-info", "instance", session?.baseUrl],
    queryFn: async (): Promise<MobileInstanceDiagnostics> => {
      const startedAt = Date.now();
      const [health, release] = await Promise.all([
        client!.getInstanceHealth(),
        client!.getInstanceRelease(),
      ]);
      return {
        health,
        latencyMs: Math.max(0, Date.now() - startedAt),
        version: release.version,
      };
    },
    enabled: activeTab === "system" && Boolean(client),
    staleTime: 60 * 1000,
    retry: 1,
  });
  const syncDiagnosticsQuery = useQuery({
    queryKey: ["mobile", "system-info", "sync", syncQueueScope],
    queryFn: () => loadMobileSyncQueueSummary(syncQueueScope),
    enabled: activeTab === "system" && Boolean(session),
    refetchInterval: activeTab === "system" ? 10_000 : false,
  });
  const tabs: Array<{ key: SettingsTab; label: string; icon: ReactNode }> = [
    { key: "general", label: "常规设置", icon: <SlidersHorizontal color={settingsIconColor} size={17} /> },
    {
      key: "account",
      label: isCloudSession ? getMobileCloudAccountTabLabel(resolvedLocale) : "登录设置",
      icon: <ShieldCheck color={settingsIconColor} size={17} />,
    },
  ];
  const systemInfoCopy = getMobileSystemInfoText(localePreference);
  const systemInfoDescription = hasUpdate ? systemInfoCopy.updateAvailableDescription : systemInfoCopy.description;
  const activeTabItem = activeTab === "system"
    ? { label: systemInfoCopy.title, icon: <Info color={settingsIconColor} size={17} /> }
    : tabs.find((tab) => tab.key === activeTab);
  const title = activeTabItem?.label ?? "我的";
  const openFeedback = async () => {
    const [instanceResult, syncResult] = await Promise.all([
      instanceDiagnosticsQuery.data || !client
        ? Promise.resolve(instanceDiagnosticsQuery.data)
        : instanceDiagnosticsQuery.refetch().then((result) => result.data),
      syncDiagnosticsQuery.data || !session
        ? Promise.resolve(syncDiagnosticsQuery.data)
        : syncDiagnosticsQuery.refetch().then((result) => result.data),
    ]);
    void Linking.openURL(buildMobileFeedbackUrl(localePreference, {
      connectionState: instanceResult ? "connected" : instanceDiagnosticsQuery.isError ? "failed" : "checking",
      instance: instanceResult,
      instanceUrl: session?.baseUrl,
      sync: syncResult,
    }));
  };

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (activeTab) {
        setActiveTab(null);
      } else {
        onClose();
      }
      return true;
    });

    return () => subscription.remove();
  }, [activeTab, onClose]);

  const cloudEmailDisplay = effectiveCloudEmail || (currentUser?.username?.includes("@") ? currentUser.username : null);
  const accountTitleName = currentUser?.displayName || cloudEmailDisplay || currentUser?.username || "—";
  const accountSubtitle = isCloudSession
    ? (cloudEmailDisplay || currentUser?.username || "")
    : `@${currentUser?.username ?? "—"} · ${currentUser?.role === "owner" ? translate("实例管理员") : translate("成员")}`;
  const cloudPlanSummary = isCloudSession
    ? resolveMobileCloudPlanSummary(cloudStatusQuery.data, session)
    : null;
  const cloudPlanDisplay = cloudPlanSummary
    ? formatMobileCloudPlanDisplay(cloudPlanSummary, resolvedLocale)
    : null;

  const renderContent = () => {
    if (activeTab === "system") {
      return (
        <View style={styles.settingsDetailList}>
          <SystemInfoCard
            connectionState={instanceDiagnosticsQuery.data ? "connected" : instanceDiagnosticsQuery.isError ? "failed" : "checking"}
            instance={instanceDiagnosticsQuery.data}
            instanceUrl={session?.baseUrl}
            sync={syncDiagnosticsQuery.data}
          />
          <MobileLegalNoticeCard />
        </View>
      );
    }
    if (activeTab === "general") {
      return (
        <GeneralSettingsPanel
          active
          clipboardUrlDetectionEnabled={clipboardUrlDetectionEnabled}
          imageCompressionEnabled={imageCompressionEnabled}
          localePreference={localePreference}
          onClipboardUrlDetectionChange={onClipboardUrlDetectionChange}
          onImageCompressionChange={onImageCompressionChange}
          onLocalePreferenceChange={onLocalePreferenceChange}
          onShowDescendantNotesChange={onShowDescendantNotesChange}
          onTapBodyToEditChange={onTapBodyToEditChange}
          showDescendantNotes={showDescendantNotes}
          showDescendantNotesSaveFailed={showDescendantNotesSaveFailed}
          startupNotebook={startupNotebook}
          tapBodyToEditEnabled={tapBodyToEditEnabled}
        />
      );
    }

    return (
      <View style={styles.settingsDetailList}>
        <View style={styles.accountSummaryCard}>
          <View style={localStyles.accountAvatarCircle}>
            {avatarUrl && !avatarLoadFailed ? (
              <Image
                accessibilityIgnoresInvertColors
                onError={() => setAvatarLoadFailed(true)}
                source={{ uri: avatarUrl }}
                style={styles.accountSummaryAvatar}
              />
            ) : avatarInitials ? (
              <Text style={localStyles.accountAvatarInitials}>{avatarInitials}</Text>
            ) : (
              <UserRound color="#2a3037" size={20} />
            )}
          </View>
          <View style={styles.accountSummaryContent}>
            <Text numberOfLines={1} style={styles.accountSummaryName}>{accountTitleName}</Text>
            {accountSubtitle ? (
              <Text numberOfLines={1} style={styles.accountSummaryHelp}>{accountSubtitle}</Text>
            ) : null}
          </View>
        </View>
        {isCloudSession ? (
          <CloudAccountSettingsPanel
            active
            onAccountEmailResolved={setCloudAccountEmail}
            onSignOut={onSignOut}
          />
        ) : (
          <AccountSecurityPanel active />
        )}
        <Pressable
          accessibilityRole="button"
          onPress={onSignOut}
          style={({ pressed }) => [styles.settingsLogoutCard, pressed && { opacity: 0.72 }]}
        >
          <Text style={styles.settingsLogoutText}>退出登录</Text>
        </Pressable>
      </View>
    );
  };

  return (
    <View
      collapsable={false}
      onLayout={() => settingsRootRef.current?.measureInWindow((_x, y) => setKeyboardOffset(y))}
      ref={settingsRootRef}
      style={styles.settingsScreen}
    >
      <View style={styles.settingsHeader}>
        {activeTab !== null ? (
          <Pressable
            accessibilityLabel="返回"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setActiveTab(null)}
            style={({ pressed }) => [localStyles.headerBackButton, pressed && localStyles.pressed]}
          >
            <ChevronLeft color="#525b66" size={21} />
          </Pressable>
        ) : null}
        <View style={[styles.settingsHeaderTitle, activeTab === null && localStyles.rootHeaderTitle]}>
          {activeTab ? activeTabItem?.icon : null}
          <Text numberOfLines={1} style={[styles.settingsTitle, activeTab === null && localStyles.rootHeaderTitleText]}>{title}</Text>
        </View>
        {activeTab === null ? (
          <Pressable
            accessibilityLabel={resolvedTheme === "dark" ? "切换到浅色模式" : "切换到深色模式"}
            accessibilityRole="button"
            onPress={toggleTheme}
            style={({ pressed }) => [localStyles.themeIconButton, pressed && localStyles.pressed]}
          >
            {resolvedTheme === "dark" ? <Sun color="#525b66" size={19} /> : <Moon color="#525b66" size={19} />}
          </Pressable>
        ) : null}
      </View>
      {/* Android draws edge-to-edge, so the window no longer resizes for the
          keyboard; pad the scroll area instead. "padding" is used on both
          platforms because "height" caches the initial height and gets it
          wrong after the screen size changes (rotation, split screen). The
          offset is this screen's distance from the top of the window (the
          avoiding view only knows its position inside this screen) plus a
          small clearance so the focused field does not touch the keyboard. */}
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={keyboardOffset + KEYBOARD_CLEARANCE} style={styles.viewBody}>
      <ScrollView
        contentContainerStyle={styles.settingsScrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={canPullToRefresh ? (
          <RefreshControl
            colors={[resolvedTheme === "dark" ? "#dddddf" : "#2a3037"]}
            onRefresh={() => void handleRefresh()}
            progressBackgroundColor={resolvedTheme === "dark" ? "#27282a" : "#ffffff"}
            refreshing={isRefreshing}
            tintColor={resolvedTheme === "dark" ? "#b6b6b8" : "#363c44"}
          />
        ) : undefined}
        showsVerticalScrollIndicator={false}
        style={styles.viewBody}
      >
        {activeTab === null ? (
          <View style={styles.settingsDetailList}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setActiveTab("account")}
              style={({ pressed }) => [localStyles.hubAccountCard, pressed && localStyles.pressed]}
            >
              <View style={localStyles.accountAvatarCircle}>
                {avatarUrl && !avatarLoadFailed ? (
                  <Image
                    accessibilityIgnoresInvertColors
                    onError={() => setAvatarLoadFailed(true)}
                    source={{ uri: avatarUrl }}
                    style={styles.accountSummaryAvatar}
                  />
                ) : avatarInitials ? (
                  <Text style={localStyles.accountAvatarInitials}>{avatarInitials}</Text>
                ) : (
                  <UserRound color="#2a3037" size={20} />
                )}
              </View>
              <View style={styles.accountSummaryContent}>
                <View style={localStyles.hubAccountNameRow}>
                  <Text numberOfLines={1} style={localStyles.hubAccountName}>{accountTitleName}</Text>
                  {cloudPlanSummary && cloudPlanDisplay ? (
                    <View
                      style={[
                        localStyles.hubPlanBadge,
                        cloudPlanSummary.isAlert
                          ? localStyles.hubPlanBadgeAlert
                          : cloudPlanSummary.kind === "ultra"
                            ? localStyles.hubPlanBadgeUltra
                            : cloudPlanSummary.kind === "pro"
                              ? localStyles.hubPlanBadgePro
                              : null,
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          localStyles.hubPlanBadgeText,
                          cloudPlanSummary.isAlert
                            ? localStyles.hubPlanBadgeTextAlert
                            : cloudPlanSummary.kind === "ultra"
                              ? localStyles.hubPlanBadgeTextUltra
                              : cloudPlanSummary.kind === "pro"
                                ? localStyles.hubPlanBadgeTextPro
                                : null,
                        ]}
                      >
                        {cloudPlanDisplay.badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                {accountSubtitle ? (
                  <Text numberOfLines={1} style={localStyles.hubAccountSub}>{accountSubtitle}</Text>
                ) : null}
                {cloudPlanDisplay?.detail ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      localStyles.hubAccountPlanMeta,
                      cloudPlanSummary?.isAlert && localStyles.hubAccountPlanMetaAlert,
                    ]}
                  >
                    {cloudPlanDisplay.detail}
                  </Text>
                ) : null}
              </View>
              <ChevronRight color="#94a3b8" size={17} />
            </Pressable>

            <View style={styles.settingsMenu}>
              {tabs.map((tab, index) => (
                <View key={tab.key}>
                  {index > 0 ? <View style={localStyles.menuDivider} /> : null}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setActiveTab(tab.key)}
                    style={({ pressed }) => [localStyles.hubMenuRow, pressed && localStyles.pressed]}
                  >
                    <View style={styles.settingsMenuLabel}>
                      <View style={styles.settingsMenuIcon}>{tab.icon}</View>
                      <Text style={localStyles.hubMenuText}>{tab.label}</Text>
                    </View>
                    <ChevronRight color="#94a3b8" size={17} />
                  </Pressable>
                </View>
              ))}
            </View>
            <View style={styles.settingsMenu}>
              <Pressable
                accessibilityHint={hasUpdate ? systemInfoCopy.updateAvailableDescription : undefined}
                accessibilityLabel={hasUpdate ? `${systemInfoCopy.title}，${systemInfoCopy.updateAvailableTitle}` : systemInfoCopy.title}
                accessibilityRole="button"
                onPress={() => setActiveTab("system")}
                style={({ pressed }) => [localStyles.hubMenuRow, pressed && localStyles.pressed]}
              >
                <View style={styles.settingsMenuLabel}>
                  <View style={styles.settingsMenuIcon}><Info color={settingsIconColor} size={17} /></View>
                  <View style={styles.settingsFeedbackCopy}>
                    <View style={styles.settingsMenuTitleRow}>
                      <Text style={localStyles.hubMenuText}>{systemInfoCopy.title}</Text>
                      {hasUpdate ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={localStyles.updateDot} /> : null}
                    </View>
                    <Text style={[styles.settingsFeedbackDescription, hasUpdate && localStyles.neutralUpdateDescription]}>
                      {systemInfoDescription}
                    </Text>
                  </View>
                </View>
                <ChevronRight color="#94a3b8" size={17} />
              </Pressable>
              <View style={localStyles.menuDivider} />
              <Pressable
                accessibilityRole="link"
                onPress={() => void openFeedback()}
                style={({ pressed }) => [localStyles.hubMenuRow, pressed && localStyles.pressed]}
              >
                <View style={styles.settingsMenuLabel}>
                  <View style={[styles.settingsMenuIcon, styles.settingsFeedbackIcon]}><MessageSquare color={settingsIconColor} size={17} /></View>
                  <Text style={localStyles.hubMenuText}>提个 Issue</Text>
                </View>
                <ExternalLink color="#94a3b8" size={16} />
              </Pressable>
            </View>
          </View>
        ) : renderContent()}
      </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const SystemInfoCard = ({
  connectionState,
  instance,
  instanceUrl,
  sync,
}: {
  connectionState: "checking" | "connected" | "failed";
  instance?: MobileInstanceDiagnostics;
  instanceUrl?: string;
  sync?: MobileSyncDiagnostics;
}) => {
  const [copied, setCopied] = useState(false);
  const { checkForUpdate, hasUpdate, openUpdate, status, updateKind } = useMobileUpdate();
  const localePreference = useMobileLocalePreference();
  const locale = getResolvedMobileLocale(localePreference);
  const copy = getMobileSystemInfoText(localePreference);
  const infoGroups = getMobileSystemInfoGroups(localePreference, { connectionState, instance, instanceUrl, sync });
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


const getMobileSystemInfoText = (localePreference: MobileLocaleMode) => {
  const { mobile, systemInfo } = getMobileCatalog(getResolvedMobileLocale(localePreference));
  return {
    ...mobile.systemInfo,
    client: systemInfo.client,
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
  instanceVersion: string | null | undefined,
  runtime: string | null | undefined,
) => {
  if (!isClientAheadOfInstance(MOBILE_APP_VERSION, instanceVersion)) return undefined;
  if (runtime === "cloudflare-workers") return copy.clientAheadOfInstanceCloudflare;
  if (runtime === "self-hosted-bun") return copy.clientAheadOfInstanceDocker;
  return copy.clientAheadOfInstanceUnknown;
};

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

const getMobileSystemInfoGroups = (
  localePreference: MobileLocaleMode,
  diagnostics: {
    connectionState?: "checking" | "connected" | "failed";
    instance?: MobileInstanceDiagnostics;
    instanceUrl?: string;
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
      notice: getMobileClientAheadNotice(copy, instance?.version, instance?.health.runtime),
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

const buildMobileFeedbackUrl = (
  localePreference: MobileLocaleMode,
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

const baseSettingsLocalStyles = StyleSheet.create({
  headerBackButton: {
    alignItems: "center",
    borderRadius: 10,
    height: 40,
    justifyContent: "center",
    marginRight: 4,
    width: 40,
  },
  rootHeaderTitle: {
    paddingLeft: 6,
  },
  rootHeaderTitleText: {
    color: "#2a3037",
    fontSize: 18,
    fontWeight: "800",
  },
  themeIconButton: {
    alignItems: "center",
    backgroundColor: "#f3f5f8",
    borderColor: "#e4e7ec",
    borderRadius: 22,
    borderWidth: 1,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  hubAccountCard: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  accountAvatarCircle: {
    alignItems: "center",
    backgroundColor: "#e8ecf0",
    borderColor: "#e2e8f0",
    borderRadius: 999,
    borderWidth: 1,
    height: 48,
    justifyContent: "center",
    overflow: "hidden",
    width: 48,
  },
  accountAvatarInitials: {
    color: "#2a3037",
    fontSize: 16,
    fontWeight: "700",
  },
  hubAccountNameRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    minWidth: 0,
  },
  hubAccountName: {
    color: "#2a3037",
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "700",
  },
  hubPlanBadge: {
    backgroundColor: "#f1f5f9",
    borderColor: "#e2e8f0",
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  hubPlanBadgePro: {
    backgroundColor: "#e2e8f0",
    borderColor: "#cbd5e1",
  },
  hubPlanBadgeUltra: {
    backgroundColor: "#45494e",
    borderColor: "#45494e",
  },
  hubPlanBadgeAlert: {
    backgroundColor: "#fef2f2",
    borderColor: "#fecaca",
  },
  hubPlanBadgeText: {
    color: "#525b66",
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
  },
  hubPlanBadgeTextPro: {
    color: "#2a3037",
  },
  hubPlanBadgeTextUltra: {
    color: "#ffffff",
  },
  hubPlanBadgeTextAlert: {
    color: "#dc2626",
  },
  hubAccountSub: {
    color: "#525b66",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  hubAccountPlanMeta: {
    color: "#64748b",
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  hubAccountPlanMetaAlert: {
    color: "#dc2626",
    fontWeight: "500",
  },
  hubMenuRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 58,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  hubMenuText: {
    color: "#2a3037",
    fontSize: 15,
    fontWeight: "600",
  },
  menuDivider: {
    backgroundColor: "#f1f5f9",
    height: 1,
    marginLeft: 60,
  },
  updateDot: {
    backgroundColor: "#12c578",
    borderColor: "#ffffff",
    borderRadius: 5,
    borderWidth: 1,
    height: 8,
    marginLeft: 2,
    width: 8,
  },
  neutralUpdateDescription: {
    color: "#2a3037",
    fontWeight: "600",
  },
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
    fontWeight: "500",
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

let localStyles = baseSettingsLocalStyles;
let settingsLocalStylesTheme: MobileResolvedTheme = "light";

const refreshSettingsLocalStyles = (theme: MobileResolvedTheme) => {
  if (settingsLocalStylesTheme !== theme) {
    localStyles = resolveMobileThemeStyles(baseSettingsLocalStyles, theme);
    settingsLocalStylesTheme = theme;
  }
};
