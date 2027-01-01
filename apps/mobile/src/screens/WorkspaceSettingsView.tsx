import type { Notebook, StartupNotebookPreference, AuthUser } from "@edgeever/shared/mobile-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fetch as expoFetch } from "expo/fetch";
import { useQuery } from "@tanstack/react-query";
import { AppState, BackHandler, Image, KeyboardAvoidingView, Linking, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { ChevronLeft, ChevronRight, ExternalLink, Info, MessageSquare, Moon, ShieldCheck, SlidersHorizontal, Sun, UserRound } from "../components/icons";
import { Pressable, Text } from "../components/LocalizedText";
import { MobileLegalNoticeCard } from "../components/MobileLegalNoticeCard";
import { useMobileLocale } from "../lib/mobile-locale";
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
import {
  buildMobileFeedbackUrl,
  getMobileSystemInfoText,
  SystemInfoCard,
  type MobileInstanceDiagnostics,
} from "./WorkspaceSystemInfoPanel";
import { styles } from "./workspace-styles";

type SettingsTab = "general" | "account" | "system";
export type MobileLocaleMode = MobileLocalePreference;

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
      isCloudSession,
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
            isCloudSession={isCloudSession}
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
