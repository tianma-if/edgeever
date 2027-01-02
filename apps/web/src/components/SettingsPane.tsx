import type { SidebarSettingsProps } from "@/components/settings/SidebarSettingsItem";
import {
  AudioLines,
  BookOpenText,
  PenLine,
  ChevronLeft,
  ChevronRight,
  DatabaseBackup,
  Info,
  Keyboard,
  KeyRound,
  LayoutTemplate,
  Plug,
  Share2,
  Shield,
  SlidersHorizontal,
  Sparkles,
  User,
  Users,
  Wrench,
} from "lucide-react";
import { lazy, Suspense, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getWorkspaceSession } from "@/lib/api";
import { isDesktopViewport } from "@/lib/workspace-shell";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import * as m from "motion/react-m";
import { Button } from "@/components/ui/button";

import type { ShortcutSettings } from "@/lib/app-helpers";
import type { NoteProsePatch, ResolvedNoteProse } from "@edgeever/shared";
import {
  BETA_BADGE_CLASSNAME,
  WORKSPACE_PAGE_BACK_BUTTON_CLASSNAME,
  WORKSPACE_PAGE_HEADER_DESKTOP_CLASSNAME,
  WORKSPACE_PAGE_TITLE_CLASSNAME,
} from "@/lib/workspace-ui";
import { cn } from "@/lib/utils";
import type { NoteImportController } from "@/lib/note-import/controller";
import { AuthorXSettingsLink } from "./settings/AuthorXSettingsLink";
import { FeedbackLink } from "./settings/FeedbackLink";
import { GitHubStarSettingsLink } from "./settings/GitHubStarSettingsLink";
import type { StartupNotebookSettingsProps } from "./settings/StartupNotebookSettingsItem";
import { PreferenceCard } from "./settings/PreferenceCard";
import { SponsorSettingsLink } from "./settings/SponsorSettingsLink";
import { ThemeToggle } from "./ThemeToggle";
import type { AuthSession, AuthUser, CloudInstanceInfo } from "@edgeever/shared";
import { contentEnterMotion } from "@/lib/motion";
import { useDeployedUpdateNotice } from "@/hooks/useDeployedUpdateNotice";
import { ExecutionCenterButton } from "@/components/execution/ExecutionCenterButton";

// Keep optional settings dependencies off the personal-center entry path.
const AccountInfoCard = lazy(() => import("./settings/AccountInfoCard").then((module) => ({ default: module.AccountInfoCard })));
const CloudAccountSettingsCard = lazy(() => import("./settings/CloudAccountSettingsCard").then((module) => ({ default: module.CloudAccountSettingsCard })));
const CloudAccountDeleteCard = lazy(() => import("./settings/CloudAccountSettingsCard").then((module) => ({ default: module.CloudAccountDeleteCard })));
const CloudShareDomainCard = lazy(() => import("./settings/CloudShareDomainCard").then((module) => ({ default: module.CloudShareDomainCard })));
const DesktopScheduledBackupCard = lazy(() => import("./settings/DesktopScheduledBackupCard").then((module) => ({ default: module.DesktopScheduledBackupCard })));
const DataExportCard = lazy(() => import("./settings/DataExportCard").then((module) => ({ default: module.DataExportCard })));
const DesktopLocalDataCard = lazy(() => import("./settings/DesktopLocalDataCard").then((module) => ({ default: module.DesktopLocalDataCard })));
const LoginDevicesCard = lazy(() => import("./settings/LoginDevicesCard").then((module) => ({ default: module.LoginDevicesCard })));
const ShareManagementCard = lazy(() => import("./settings/ShareManagementCard").then((module) => ({ default: module.ShareManagementCard })));
const ThirdPartyImportCard = lazy(() => import("./settings/ThirdPartyImportCard").then((module) => ({ default: module.ThirdPartyImportCard })));
const SystemInfoPanel = lazy(() => import("./settings/SystemInfoPanel").then((module) => ({ default: module.SystemInfoPanel })));
const McpConfigCard = lazy(() => import("./settings/McpConfigCard").then((module) => ({ default: module.McpConfigCard })));
const ConnectorsCard = lazy(() => import("./settings/ConnectorsCard").then((module) => ({ default: module.ConnectorsCard })));
const AiSpaceShortcutSettingsItem = lazy(() => import("./settings/AiSpaceShortcutSettingsItem").then((module) => ({ default: module.AiSpaceShortcutSettingsItem })));
const ShortcutSettingsItem = lazy(() => import("./settings/ShortcutSettingsItem").then((module) => ({ default: module.ShortcutSettingsItem })));
const PasswordCard = lazy(() => import("./settings/PasswordCard").then((module) => ({ default: module.PasswordCard })));
const TwoFactorCard = lazy(() => import("./settings/TwoFactorCard").then((module) => ({ default: module.TwoFactorCard })));
const UserManagementCard = lazy(() => import("./settings/UserManagementCard").then((module) => ({ default: module.UserManagementCard })));
const ObjectStorageCard = lazy(() => import("./settings/ObjectStorageCard").then((module) => ({ default: module.ObjectStorageCard })));
const AiModelCard = lazy(() => import("./settings/AiModelCard").then((module) => ({ default: module.AiModelCard })));
const DecisionModelCard = lazy(() => import("./settings/DecisionModelCard").then((module) => ({ default: module.DecisionModelCard })));
const SpeechTranscriptionCard = lazy(() => import("./settings/SpeechTranscriptionCard").then((module) => ({ default: module.SpeechTranscriptionCard })));
const DesktopAcpAgentCard = lazy(() => import("./settings/DesktopAcpAgentCard").then((module) => ({ default: module.DesktopAcpAgentCard })));

const subscribeViewport = (callback: () => void) => {
  const media = window.matchMedia("(min-width: 1024px)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
};

interface SettingsPaneProps {
  startupNotebook: StartupNotebookSettingsProps;
  onClose: () => void;
  onOpenTemplates: () => void;
  onOpenAiPrompts: () => void;
  sidebarSettings: SidebarSettingsProps;
  imageCompressionEnabled: boolean;
  onImageCompressionChange: (enabled: boolean) => void;
  shortcutSettings: ShortcutSettings;
  onShortcutSettingsChange: (settings: ShortcutSettings) => void;
  noteProse: ResolvedNoteProse;
  onNoteProseChange: (patch: NoteProsePatch) => void;
  onLogout: () => void;
  isLoggingOut: boolean;
  authRequired: boolean;
  demoMode: boolean;
  allowExternalObjectStorage?: boolean;
  cloud?: CloudInstanceInfo | null;
  isOwner: boolean;
  user: AuthUser | null;
  refreshWorkspaceAfterImport: () => Promise<void>;
  noteImport: NoteImportController;
  defaultImportNotebookId: string | null;
  onOpenExecutionCenter: () => void;
  onOpenMemo: (memoId: string, notebookId: string) => void;
  onOpenNotebook?: (notebookId: string) => void;
}

// Slate and brand color variables already switch values with the root theme.
const SettingsGroup = ({ children }: { children: ReactNode }) => (
  <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-card [&>*]:rounded-none [&>*]:border-0 [&>*]:bg-transparent [&>*+*]:border-t [&>*+*]:border-slate-200/80">
    {children}
  </div>
);

const SettingsLoadingFallback = () => {
  const { t } = useTranslation();
  return <div role="status" className="p-6 text-sm text-slate-500">{t("workspace.loading.settings")}</div>;
};

type TabKey = "general" | "reading" | "editing" | "shortcuts" | "users" | "data" | "ai" | "mcp" | "connectors" | "speech" | "sharing" | "advanced" | "account" | "system";

interface TabItem {
  key: TabKey;
  label: string;
  badge?: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const SettingsPane = ({
  startupNotebook,
  onClose,
  onOpenTemplates,
  onOpenAiPrompts,
  sidebarSettings,
  imageCompressionEnabled,
  onImageCompressionChange,
  shortcutSettings,
  onShortcutSettingsChange,
  noteProse,
  onNoteProseChange,
  onLogout,
  isLoggingOut,
  authRequired,
  demoMode,
  allowExternalObjectStorage = true,
  cloud = null,
  isOwner,
  user,
  refreshWorkspaceAfterImport,
  noteImport,
  defaultImportNotebookId,
  onOpenExecutionCenter,
  onOpenMemo,
  onOpenNotebook,
}: SettingsPaneProps) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const authSessionQuery = useQuery<AuthSession>({
    queryKey: ["auth", "session"],
    queryFn: getWorkspaceSession,
    enabled: false,
  });
  const authSession = authSessionQuery.data ?? queryClient.getQueryData<AuthSession>(["auth", "session"]);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const selectTab = (tab: TabKey | null) => setSearchParams(tab ? { tab } : {}, { replace: true });
  const { unseen: deployedUpdateUnseen } = useDeployedUpdateNotice();
  const canClearLocalData = Boolean(window.edgeeverDesktop?.canClearLocalData);
  const canManageUsers = isOwner && !cloud;
  const [devShowWebExport, setDevShowWebExport] = useState(false);

  const tabItems: TabItem[] = [
    {
      key: "general",
      label: t("settings.tabs.general"),
      icon: SlidersHorizontal,
    },
    {
      key: "reading",
      label: t("settings.tabs.reading"),
      icon: BookOpenText,
    },
    {
      key: "editing",
      label: t("settings.tabs.editing"),
      icon: PenLine,
    },
    {
      key: "shortcuts",
      label: t("settings.tabs.shortcuts"),
      icon: Keyboard,
    },
    {
      key: "ai",
      label: t("settings.tabs.ai"),
      icon: Sparkles,
    },
    {
      key: "mcp",
      label: t("settings.tabs.mcp"),
      icon: KeyRound,
    },
    {
      key: "connectors",
      label: t("connectors.tabLabel"),
      icon: Plug,
      badge: "Beta",
    },
    {
      key: "speech",
      label: t("settings.tabs.speech"),
      icon: AudioLines,
    },
    {
      key: "data",
      label: t("settings.tabs.data"),
      icon: DatabaseBackup,
    },
    {
      key: "sharing",
      label: t("sharing.managementTitle"),
      icon: Share2,
    },
    ...(canManageUsers
      ? [
          {
            key: "users" as const,
            label: t("users.title"),
            icon: Users,
          },
        ]
      : []),
    ...(isOwner || canClearLocalData
      ? [
          {
            key: "advanced" as const,
            label: t("settings.tabs.advanced"),
            icon: Wrench,
          },
        ]
      : []),
    {
      key: "account",
      label: t("settings.tabs.account"),
      icon: Shield,
    },
    {
      key: "system",
      label: t("systemInfo.title"),
      icon: Info,
    },
  ];

  const selectedTab = tabItems.find((item) => item.key === requestedTab)?.key ?? null;
  const activeTab = selectedTab ?? "general";
  const activeMobileTab = selectedTab;

  const mobileTabItems = tabItems.filter((item) => item.key !== "shortcuts" || import.meta.env.DEV);

  const handleBack = () => {
    if (window.matchMedia("(max-width: 1023px)").matches && activeMobileTab !== null) {
      selectTab(null);
    } else {
      onClose();
    }
  };

  const getHeaderTitle = () => {
    if (activeMobileTab !== null) {
      const activeItem = tabItems.find((item) => item.key === activeMobileTab);
      return activeItem ? activeItem.label : t("settings.title");
    }
    return t("settings.title");
  };

  const HeaderIcon = (() => {
    if (activeMobileTab !== null) {
      const activeItem = tabItems.find((item) => item.key === activeMobileTab);
      return activeItem ? activeItem.icon : User;
    }
    return User;
  })();

  const desktopViewport = useSyncExternalStore(subscribeViewport, isDesktopViewport);
  const renderTabContent = (key: TabKey, desktopLayout: boolean) => {
    // Mount only the visible layout so hidden tabs do not load code or run queries.
    if (desktopLayout !== desktopViewport) return null;
    switch (key) {
      case "general":
      case "reading":
      case "editing":
        return (
          <div className="grid gap-6">
            <PreferenceCard
              sidebarSettings={sidebarSettings}
              section={key}
              startupNotebook={startupNotebook}
              demoMode={demoMode}
              imageCompressionEnabled={imageCompressionEnabled}
              onImageCompressionChange={onImageCompressionChange}
              noteProse={noteProse}
              onNoteProseChange={onNoteProseChange}
            />
            {key === "general" ? (
              <div className="hidden divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-card lg:block">
                <GitHubStarSettingsLink />
                <FeedbackLink />
                <AuthorXSettingsLink />
                <SponsorSettingsLink />
              </div>
            ) : null}
          </div>
        );
      case "shortcuts":
        return (
          <div className="grid gap-6">
            <AiSpaceShortcutSettingsItem />
            <ShortcutSettingsItem
              shortcutSettings={shortcutSettings}
              onShortcutSettingsChange={onShortcutSettingsChange}
            />
          </div>
        );
      case "users":
        return canManageUsers ? (
          <SettingsGroup>
            <UserManagementCard demoMode={demoMode} />
          </SettingsGroup>
        ) : null;
      case "data":
        return (
          <SettingsGroup>
            {import.meta.env.DEV && (
              <div className="flex items-center justify-between rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700">
                <span>Dev 预览模式：{devShowWebExport ? "当前为 Web 端原生导出卡片" : "当前为桌面端备份与恢复预览"}</span>
                <button
                  type="button"
                  className="font-medium underline hover:text-amber-900"
                  onClick={() => setDevShowWebExport((prev) => !prev)}
                >
                  {devShowWebExport ? "切换到桌面端预览" : "切换到 Web 原生导出"}
                </button>
              </div>
            )}
            {window.edgeeverDesktop?.backup || (import.meta.env.DEV && !devShowWebExport) ? (
              <DesktopScheduledBackupCard />
            ) : (
              <DataExportCard refreshWorkspaceAfterImport={refreshWorkspaceAfterImport} />
            )}
            <ThirdPartyImportCard controller={noteImport} defaultNotebookId={defaultImportNotebookId} />
          </SettingsGroup>
        );
      case "sharing":
        return (
          <div className="grid gap-4">
            {cloud && !demoMode ? <CloudShareDomainCard cloud={cloud} /> : null}
            <ShareManagementCard userId={user?.id ?? null} onOpenMemo={onOpenMemo} />
          </div>
        );
      case "ai":
        return (
          <SettingsGroup>
            <DesktopAcpAgentCard />
            <AiModelCard />
            <DecisionModelCard demoMode={demoMode} />
          </SettingsGroup>
        );
      case "speech":
        return (
          <SettingsGroup>
            <SpeechTranscriptionCard demoMode={demoMode} />
          </SettingsGroup>
        );
      case "mcp":
        return (
          <SettingsGroup>
            <McpConfigCard cloud={cloud} readOnly={authSession?.readOnly === true} />
          </SettingsGroup>
        );
      case "connectors":
        return (
          <SettingsGroup>
            <ConnectorsCard
              demoMode={demoMode}
              defaultNotebookId={defaultImportNotebookId}
              onImported={refreshWorkspaceAfterImport}
              onOpenMemo={onOpenMemo}
              onOpenNotebook={onOpenNotebook}
            />
          </SettingsGroup>
        );
      case "advanced":
        return (
          <SettingsGroup>
            {isOwner ? (
              <ObjectStorageCard
                demoMode={demoMode}
                allowExternalObjectStorage={allowExternalObjectStorage}
                cloud={cloud}
              />
            ) : null}
            {canClearLocalData ? <DesktopLocalDataCard /> : null}
          </SettingsGroup>
        );
      case "account":
        return (
          <div className="grid gap-4">
            <AccountInfoCard
              user={user}
              cloud={cloud}
              storageQuotaBytes={authSession?.storageQuotaBytes ?? null}
              storageUsedBytes={authSession?.storageUsedBytes ?? null}
              readOnly={authSession?.readOnly === true}
              isLoggingOut={isLoggingOut}
              onLogout={onLogout}
            />
            {cloud && !demoMode ? <CloudAccountSettingsCard cloud={cloud} /> : null}
            {authRequired && !cloud ? (
              <SettingsGroup>
                <PasswordCard authRequired={authRequired} demoMode={demoMode} />
                {demoMode ? null : <TwoFactorCard authRequired={authRequired} />}
              </SettingsGroup>
            ) : null}
            {demoMode ? null : (
              <LoginDevicesCard authRequired={authRequired} />
            )}
            {cloud && !demoMode ? <CloudAccountDeleteCard cloud={cloud} onLogout={onLogout} /> : null}
          </div>
        );
      case "system":
        return <SystemInfoPanel />;
      default:
        return null;
    }
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-x-hidden bg-workspace-canvas">
      <header data-mac-window-header="page" className={`flex h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-end justify-between gap-2 border-b border-slate-200 bg-card px-4 pb-3 pt-[env(safe-area-inset-top)] ${WORKSPACE_PAGE_HEADER_DESKTOP_CLASSNAME}`}>
        <div className="flex min-w-0 items-center gap-3 lg:gap-2">
          <Button
            size="icon"
            variant="ghost"
            title={t("common.back")}
            aria-label={t("common.back")}
            onClick={handleBack}
            className={WORKSPACE_PAGE_BACK_BUTTON_CLASSNAME}
          >
            <ChevronLeft className="h-5 w-5 text-slate-500 lg:h-4 lg:w-4" />
          </Button>
          <div className="min-w-0">
            <h1 className={`flex items-center gap-2 ${WORKSPACE_PAGE_TITLE_CLASSNAME}`}>
              <HeaderIcon className="h-4 w-4 shrink-0 text-slate-900" />
              <span className="truncate text-slate-900">{getHeaderTitle()}</span>
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <ExecutionCenterButton onClick={onOpenExecutionCenter} />
          <ThemeToggle className="inline-flex lg:h-7 lg:w-7" showLabel />
        </div>
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 bg-workspace-canvas">
        {/* 桌面端布局：全宽滚动 + 居中双栏，避免滚动条悬在卡片边 */}
        <div className="hidden lg:block flex-1 min-h-0 min-w-0 overflow-y-auto [scrollbar-gutter:stable]">
          <div className="mx-auto flex w-full max-w-5xl items-start gap-6 px-6 py-6">
            {/* 左侧垂直 Tab 栏 */}
            <aside className="sticky top-6 max-h-[calc(100dvh-5.25rem)] w-52 shrink-0 flex flex-col gap-1 overflow-y-auto">
              {tabItems.map((item) => {
                const Icon = item.icon;
                const isSelected = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => selectTab(item.key)}
                    className={cn(
                      "flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs leading-5 transition-all duration-150 text-left w-full",
                      isSelected
                        ? "bg-workspace-selection font-normal text-slate-950"
                        : "font-normal text-slate-600 hover:bg-workspace-hover hover:text-slate-900"
                    )}
                  >
                    <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                      <Icon className={cn("h-4 w-4 transition-colors", isSelected ? "text-slate-950" : "text-slate-400")} />
                      {item.key === "system" && deployedUpdateUnseen ? <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-2 ring-workspace-canvas" /> : null}
                    </span>
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge ? (
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[10px] font-normal leading-none tracking-wide",
                          isSelected
                            ? "bg-slate-200/70 text-slate-500"
                            : "bg-slate-200/50 text-slate-400"
                        )}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </aside>

            {/* 右侧设置内容区 */}
            <main className="flex-1 min-w-0 pb-6">
              <m.div key={activeTab} className="grid gap-4" {...contentEnterMotion}>
                <Suspense fallback={<SettingsLoadingFallback />}>
                  {renderTabContent(activeTab, true)}
                </Suspense>
              </m.div>
            </main>
          </div>
        </div>

        {/* 移动端布局 */}
        <div className="flex lg:hidden flex-1 flex-col min-h-0 min-w-0 overflow-y-auto [scrollbar-gutter:stable] px-4 py-4">
          {activeMobileTab === null ? (
            /* 分类主菜单 */
            <div className="grid gap-2">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-card">
                <button
                  type="button"
                  onClick={onOpenTemplates}
                  className="flex w-full items-center justify-between gap-4 p-4 text-left transition-colors hover:bg-slate-50/50"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100">
                      <LayoutTemplate className="h-4 w-4 text-slate-700" />
                    </div>
                    <span className="text-xs font-normal leading-5 text-slate-800">{t("nav.templates")}</span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={onOpenAiPrompts}
                  className="flex w-full items-center justify-between gap-4 border-t border-slate-100 p-4 text-left transition-colors hover:bg-slate-50/50"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100">
                      <Sparkles className="h-4 w-4 text-slate-700" />
                    </div>
                    <span className="text-xs font-normal leading-5 text-slate-800">{t("nav.prompts")}</span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
              </div>
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-card">
                {mobileTabItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => selectTab(item.key)}
                      className="flex w-full items-center justify-between gap-4 p-4 text-left transition-colors hover:bg-slate-50/50"
                    >
                      <div className="flex items-center gap-3">
                        <div className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100">
                          <Icon className="h-4 w-4 text-slate-700" />
                          {item.key === "system" && deployedUpdateUnseen ? <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-2 ring-card" /> : null}
                        </div>
                        <span className="text-xs font-normal leading-5 text-slate-800">{item.label}</span>
                        {item.badge ? (
                          <span className={BETA_BADGE_CLASSNAME}>{item.badge}</span>
                        ) : null}
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </button>
                  );
                })}
              </div>
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-card">
                <GitHubStarSettingsLink />
                <FeedbackLink />
                <AuthorXSettingsLink />
                <SponsorSettingsLink />
              </div>
            </div>
          ) : (
            /* 详情页面 */
            <m.div key={activeMobileTab} className="grid gap-4" {...contentEnterMotion}>
              <Suspense fallback={<SettingsLoadingFallback />}>
                {renderTabContent(activeMobileTab, false)}
              </Suspense>
            </m.div>
          )}
        </div>
      </div>
    </div>
  );
};
