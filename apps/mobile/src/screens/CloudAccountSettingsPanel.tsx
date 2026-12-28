import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetch as expoFetch } from "expo/fetch";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, View } from "react-native";
import { ActivityIndicator, ChevronRight, MonitorSmartphone, RefreshCw, Trash2 } from "../components/icons";
import { Alert, Pressable, Text, TextInput } from "../components/LocalizedText";
import { AppleLogoIcon, GitHubLogoIcon, GoogleLogoIcon } from "../components/OAuthProviderIcons";
import {
  deleteMobileCloudAccount,
  fetchMobileCloudAccountStatus,
  MobileCloudAccountError,
  resolveMobileCloudPlanSummary,
  revokeAllMobileCloudSessions,
  unlinkMobileCloudIdentity,
  type MobileCloudAccountStatus,
  type MobileCloudAuthProvider,
} from "../lib/mobile-cloud-account";
import { formatMobileCopy, getMobileCatalog, useMobileLocale, type MobileLocale } from "../lib/mobile-locale";
import { resolveMobileThemeStyles, useMobileTheme, type MobileResolvedTheme } from "../lib/mobile-theme";
import { useSession } from "../lib/session";

const CLOUD_PROVIDERS: Array<{ key: MobileCloudAuthProvider; label: string }> = [
  { key: "google", label: "Google" },
  { key: "apple", label: "Apple" },
  { key: "github", label: "GitHub" },
];

type MobileCloudExtraCopy = {
  sectionWorkspace: string;
  currentPlan: string;
  badgeTrial: string;
  badgeReadOnly: string;
  badgeGrace: string;
  badgePaused: string;
  trialDetailWithDate: string;
  trialDetailDateOnly: string;
  trialDetailDaysOnly: string;
  validUntil: string;
  validUntilWithDays: string;
  readOnlyUntil: string;
  graceUntil: string;
  pausedDetail: string;
  planManagementFootnoteWithEmail: string;
  planManagementFootnote: string;
  sectionIdentities: string;
  sectionSecurity: string;
  linked: string;
  unlinked: string;
  unlink: string;
  unlinking: string;
  retry: string;
  confirmUnlinkTitle: string;
  confirmUnlinkDescription: string;
  confirmEmailMismatch: string;
};

const EXTRA_COPY: Record<MobileLocale, MobileCloudExtraCopy> = {
  "zh-CN": {
    sectionWorkspace: "云端工作区",
    currentPlan: "当前方案",
    badgeTrial: "免费试用",
    badgeReadOnly: "只读模式",
    badgeGrace: "宽限期",
    badgePaused: "已暂停",
    trialDetailWithDate: "剩余 {{days}} 天 · 至 {{date}}",
    trialDetailDateOnly: "试用期至 {{date}}",
    trialDetailDaysOnly: "剩余 {{days}} 天",
    validUntil: "有效期至 {{date}}",
    validUntilWithDays: "有效期至 {{date}}（剩余 {{days}} 天）",
    readOnlyUntil: "只读导出模式（至 {{date}}），暂不可编辑或上传。",
    graceUntil: "宽限期至 {{date}}",
    pausedDetail: "工作区在线同步已暂停，请查收注册邮箱通知。",
    planManagementFootnoteWithEmail: "此应用暂不支持管理云端方案。工作区状态变更通知会发送至注册邮箱（{{email}}），请留意查收邮件。",
    planManagementFootnote: "此应用暂不支持管理云端方案。工作区状态变更通知会发送至你的注册邮箱，请留意查收邮件。",
    sectionIdentities: "登录方式",
    sectionSecurity: "会话与账号",
    linked: "已关联",
    unlinked: "未关联",
    unlink: "解绑",
    unlinking: "解绑中…",
    retry: "重试",
    confirmUnlinkTitle: "解绑 {{provider}}？",
    confirmUnlinkDescription: "解绑后将无法使用该 {{provider}} 账号直接登录，其他已关联方式不受影响。",
    confirmEmailMismatch: "输入的邮箱与当前账号邮箱不一致。",
  },
  "zh-TW": {
    sectionWorkspace: "雲端工作區",
    currentPlan: "目前方案",
    badgeTrial: "免費試用",
    badgeReadOnly: "唯讀模式",
    badgeGrace: "寬限期",
    badgePaused: "已暫停",
    trialDetailWithDate: "剩餘 {{days}} 天 · 至 {{date}}",
    trialDetailDateOnly: "試用期至 {{date}}",
    trialDetailDaysOnly: "剩餘 {{days}} 天",
    validUntil: "有效期至 {{date}}",
    validUntilWithDays: "有效期至 {{date}}（剩餘 {{days}} 天）",
    readOnlyUntil: "唯讀匯出模式（至 {{date}}），暫不可編輯或上傳。",
    graceUntil: "寬限期至 {{date}}",
    pausedDetail: "工作區線上同步已暫停，請查收註冊電子郵件通知。",
    planManagementFootnoteWithEmail: "此應用程式暫不支援管理雲端方案。工作區狀態變更通知會寄送至註冊電子郵件（{{email}}），請留意查收。",
    planManagementFootnote: "此應用程式暫不支援管理雲端方案。工作區狀態變更通知會寄送至你的註冊電子郵件，請留意查收。",
    sectionIdentities: "登入方式",
    sectionSecurity: "工作階段與帳號",
    linked: "已連結",
    unlinked: "未連結",
    unlink: "解除連結",
    unlinking: "解除中…",
    retry: "重試",
    confirmUnlinkTitle: "解除連結 {{provider}}？",
    confirmUnlinkDescription: "解除後將無法使用該 {{provider}} 帳號直接登入，其他已連結方式不受影響。",
    confirmEmailMismatch: "輸入的電子郵件與目前帳號不符。",
  },
  "en-US": {
    sectionWorkspace: "Cloud workspace",
    currentPlan: "Current plan",
    badgeTrial: "Free trial",
    badgeReadOnly: "Read-only",
    badgeGrace: "Grace period",
    badgePaused: "Paused",
    trialDetailWithDate: "{{days}} days left · Ends {{date}}",
    trialDetailDateOnly: "Trial ends {{date}}",
    trialDetailDaysOnly: "{{days}} days left",
    validUntil: "Valid until {{date}}",
    validUntilWithDays: "Valid until {{date}} ({{days}} days left)",
    readOnlyUntil: "Read-only export mode (until {{date}}). Editing and uploads are paused.",
    graceUntil: "Grace period until {{date}}",
    pausedDetail: "Online sync is paused. Check notifications sent to your registered email.",
    planManagementFootnoteWithEmail: "Cloud plan management is not available in this app. Workspace status notices are sent to your registered email ({{email}}).",
    planManagementFootnote: "Cloud plan management is not available in this app. Workspace status notices are sent to your registered email.",
    sectionIdentities: "Sign-in methods",
    sectionSecurity: "Sessions & Account",
    linked: "Linked",
    unlinked: "Not linked",
    unlink: "Unlink",
    unlinking: "Unlinking…",
    retry: "Retry",
    confirmUnlinkTitle: "Unlink {{provider}}?",
    confirmUnlinkDescription: "You will no longer sign in with {{provider}}. Your other linked methods remain active.",
    confirmEmailMismatch: "The email entered does not match your account email.",
  },
  ja: {
    sectionWorkspace: "クラウドワークスペース",
    currentPlan: "現在のプラン",
    badgeTrial: "無料トライアル",
    badgeReadOnly: "読み取り専用",
    badgeGrace: "猶予期間",
    badgePaused: "一時停止中",
    trialDetailWithDate: "残り {{days}} 日・{{date}} まで",
    trialDetailDateOnly: "トライアル期限：{{date}}",
    trialDetailDaysOnly: "残り {{days}} 日",
    validUntil: "有効期限：{{date}}",
    validUntilWithDays: "有効期限：{{date}}（残り {{days}} 日）",
    readOnlyUntil: "読み取り専用モード（{{date}} まで）。編集とアップロードは停止中です。",
    graceUntil: "猶予期間：{{date}} まで",
    pausedDetail: "オンライン同期は一時停止中です。登録メールアドレス宛の通知をご確認ください。",
    planManagementFootnoteWithEmail: "このアプリではクラウドプランの管理に対応していません。ワークスペースの状態通知は登録メールアドレス（{{email}}）宛に送信されます。",
    planManagementFootnote: "このアプリではクラウドプランの管理に対応していません。ワークスペースの状態通知は登録メールアドレス宛に送信されます。",
    sectionIdentities: "ログイン方法",
    sectionSecurity: "セッションとアカウント",
    linked: "連携済み",
    unlinked: "未連携",
    unlink: "連携解除",
    unlinking: "解除中…",
    retry: "再試行",
    confirmUnlinkTitle: "{{provider}} の連携を解除しますか？",
    confirmUnlinkDescription: "解除後は {{provider}} で直接サインインできなくなります。他の連携済みログイン方法は引き続き利用できます。",
    confirmEmailMismatch: "入力したメールアドレスがアカウントと一致しません。",
  },
  es: {
    sectionWorkspace: "Espacio en la nube",
    currentPlan: "Plan actual",
    badgeTrial: "Prueba gratuita",
    badgeReadOnly: "Solo lectura",
    badgeGrace: "Período de gracia",
    badgePaused: "En pausa",
    trialDetailWithDate: "Quedan {{days}} días · Hasta {{date}}",
    trialDetailDateOnly: "Prueba hasta {{date}}",
    trialDetailDaysOnly: "Quedan {{days}} días",
    validUntil: "Válido hasta {{date}}",
    validUntilWithDays: "Válido hasta {{date}} (quedan {{days}} días)",
    readOnlyUntil: "Modo de exportación de solo lectura (hasta {{date}}). La edición está pausada.",
    graceUntil: "Período de gracia hasta {{date}}",
    pausedDetail: "La sincronización está pausada. Revisa los avisos enviados a tu correo registrado.",
    planManagementFootnoteWithEmail: "La gestión del plan en la nube no está disponible en esta app. Los avisos de estado se envían a tu correo registrado ({{email}}).",
    planManagementFootnote: "La gestión del plan en la nube no está disponible en esta app. Los avisos de estado se envían a tu correo registrado.",
    sectionIdentities: "Métodos de acceso",
    sectionSecurity: "Sesiones y cuenta",
    linked: "Vinculado",
    unlinked: "No vinculado",
    unlink: "Desvincular",
    unlinking: "Desvinculando…",
    retry: "Reintentar",
    confirmUnlinkTitle: "¿Desvincular {{provider}}?",
    confirmUnlinkDescription: "Ya no podrás iniciar sesión con {{provider}}, pero los demás métodos vinculados seguirán funcionando.",
    confirmEmailMismatch: "El correo ingresado no coincide con el de tu cuenta.",
  },
  de: {
    sectionWorkspace: "Cloud-Arbeitsbereich",
    currentPlan: "Aktueller Tarif",
    badgeTrial: "Testphase",
    badgeReadOnly: "Schreibgeschützt",
    badgeGrace: "Kulanzzeit",
    badgePaused: "Pausiert",
    trialDetailWithDate: "Noch {{days}} Tage · Bis {{date}}",
    trialDetailDateOnly: "Testphase bis {{date}}",
    trialDetailDaysOnly: "Noch {{days}} Tage",
    validUntil: "Gültig bis {{date}}",
    validUntilWithDays: "Gültig bis {{date}} (noch {{days}} Tage)",
    readOnlyUntil: "Schreibgeschützter Exportmodus (bis {{date}}). Bearbeitung ist pausiert.",
    graceUntil: "Kulanzzeit bis {{date}}",
    pausedDetail: "Die Online-Synchronisierung ist pausiert. Prüfe die Hinweise in deiner registrierten E-Mail.",
    planManagementFootnoteWithEmail: "Die Verwaltung des Cloud-Tarifs ist in dieser App nicht verfügbar. Statushinweise werden an deine registrierte E-Mail ({{email}}) gesendet.",
    planManagementFootnote: "Die Verwaltung des Cloud-Tarifs ist in dieser App nicht verfügbar. Statushinweise werden an deine registrierte E-Mail gesendet.",
    sectionIdentities: "Anmeldemethoden",
    sectionSecurity: "Sitzungen & Konto",
    linked: "Verknüpft",
    unlinked: "Nicht verknüpft",
    unlink: "Trennen",
    unlinking: "Wird getrennt…",
    retry: "Erneut versuchen",
    confirmUnlinkTitle: "{{provider}} trennen?",
    confirmUnlinkDescription: "Du kannst dich dann nicht mehr mit {{provider}} anmelden. Andere verknüpfte Methoden bleiben aktiv.",
    confirmEmailMismatch: "Die eingegebene E-Mail stimmt nicht mit deinem Konto überein.",
  },
  fr: {
    sectionWorkspace: "Espace cloud",
    currentPlan: "Offre actuelle",
    badgeTrial: "Essai gratuit",
    badgeReadOnly: "Lecture seule",
    badgeGrace: "Période de grâce",
    badgePaused: "En pause",
    trialDetailWithDate: "{{days}} jours restants · Fin le {{date}}",
    trialDetailDateOnly: "Essai jusqu'au {{date}}",
    trialDetailDaysOnly: "{{days}} jours restants",
    validUntil: "Valable jusqu'au {{date}}",
    validUntilWithDays: "Valable jusqu'au {{date}} ({{days}} jours restants)",
    readOnlyUntil: "Mode exportation lecture seule (jusqu'au {{date}}). L'édition est en pause.",
    graceUntil: "Période de grâce jusqu'au {{date}}",
    pausedDetail: "La synchronisation est en pause. Consultez les notifications envoyées à votre e-mail.",
    planManagementFootnoteWithEmail: "La gestion de l'offre cloud n'est pas disponible dans cette application. Les notifications de statut sont envoyées à votre adresse e-mail enregistrée ({{email}}).",
    planManagementFootnote: "La gestion de l'offre cloud n'est pas disponible dans cette application. Les notifications de statut sont envoyées à votre adresse e-mail enregistrée.",
    sectionIdentities: "Méthodes de connexion",
    sectionSecurity: "Sessions et compte",
    linked: "Associé",
    unlinked: "Non associé",
    unlink: "Dissocier",
    unlinking: "Dissociation…",
    retry: "Réessayer",
    confirmUnlinkTitle: "Dissocier {{provider}} ?",
    confirmUnlinkDescription: "Vous ne pourrez plus vous connecter avec {{provider}}, mais vos autres méthodes associées resteront actives.",
    confirmEmailMismatch: "L'adresse e-mail saisie ne correspond pas à celle de votre compte.",
  },
  pl: {
    sectionWorkspace: "Przestrzeń w chmurze",
    currentPlan: "Aktualny plan",
    badgeTrial: "Okres próbny",
    badgeReadOnly: "Tylko do odczytu",
    badgeGrace: "Okres karencji",
    badgePaused: "Wstrzymano",
    trialDetailWithDate: "Pozostało {{days}} dni · Do {{date}}",
    trialDetailDateOnly: "Okres próbny do {{date}}",
    trialDetailDaysOnly: "Pozostało {{days}} dni",
    validUntil: "Ważny do {{date}}",
    validUntilWithDays: "Ważny do {{date}} (pozostało {{days}} dni)",
    readOnlyUntil: "Tryb eksportu tylko do odczytu (do {{date}}). Edycja jest wstrzymana.",
    graceUntil: "Okres karencji do {{date}}",
    pausedDetail: "Synchronizacja online jest wstrzymana. Sprawdź powiadomienia e-mail.",
    planManagementFootnoteWithEmail: "Zarządzanie planem w chmurze nie jest dostępne w tej aplikacji. Powiadomienia o statusie są wysyłane na adres {{email}}.",
    planManagementFootnote: "Zarządzanie planem w chmurze nie jest dostępne w tej aplikacji. Powiadomienia o statusie są wysyłane na zarejestrowany adres e-mail.",
    sectionIdentities: "Metody logowania",
    sectionSecurity: "Sesje i konto",
    linked: "Połączono",
    unlinked: "Niepołączono",
    unlink: "Odłącz",
    unlinking: "Odłączanie…",
    retry: "Spróbuj ponownie",
    confirmUnlinkTitle: "Odłączyć {{provider}}?",
    confirmUnlinkDescription: "Nie będzie już można logować się przez {{provider}}, ale pozostałe połączone metody nadal będą działać.",
    confirmEmailMismatch: "Wpisany adres e-mail nie zgadza się z adresem konta.",
  },
  ru: {
    sectionWorkspace: "Облачное пространство",
    currentPlan: "Текущий тариф",
    badgeTrial: "Пробный период",
    badgeReadOnly: "Только чтение",
    badgeGrace: "Льготный период",
    badgePaused: "Приостановлено",
    trialDetailWithDate: "Осталось {{days}} дн. · До {{date}}",
    trialDetailDateOnly: "Пробный период до {{date}}",
    trialDetailDaysOnly: "Осталось {{days}} дн.",
    validUntil: "Действует до {{date}}",
    validUntilWithDays: "Действует до {{date}} (осталось {{days}} дн.)",
    readOnlyUntil: "Режим только чтения (до {{date}}). Редактирование приостановлено.",
    graceUntil: "Льготный период до {{date}}",
    pausedDetail: "Синхронизация приостановлена. Проверьте уведомления на вашей почте.",
    planManagementFootnoteWithEmail: "Управление облачным тарифом недоступно в этом приложении. Уведомления о статусе отправляются на вашу почту ({{email}}).",
    planManagementFootnote: "Управление облачным тарифом недоступно в этом приложении. Уведомления о статусе отправляются на вашу зарегистрированную почту.",
    sectionIdentities: "Способы входа",
    sectionSecurity: "Сеансы и аккаунт",
    linked: "Привязан",
    unlinked: "Не привязан",
    unlink: "Отвязать",
    unlinking: "Отвязка…",
    retry: "Повторить",
    confirmUnlinkTitle: "Отвязать {{provider}}?",
    confirmUnlinkDescription: "Вы больше не сможете входить через {{provider}}, но остальные привязанные способы продолжат работать.",
    confirmEmailMismatch: "Введённый адрес эл. почты не совпадает с адресом аккаунта.",
  },
};

export const CloudAccountSettingsPanel = ({
  active,
  onAccountEmailResolved,
  onSignOut,
}: {
  active: boolean;
  onAccountEmailResolved?: (email: string | null) => void;
  onSignOut: () => void;
}) => {
  const { resolvedTheme } = useMobileTheme();
  refreshCloudAccountStyles(resolvedTheme);
  const { resolvedLocale } = useMobileLocale();
  const catalog = getMobileCatalog(resolvedLocale);
  const copy = catalog.cloudAccount;
  const extra = EXTRA_COPY[resolvedLocale] ?? EXTRA_COPY["en-US"];
  const cancelLabel = catalog.common.cancel;
  const { session } = useSession();
  const queryClient = useQueryClient();

  const [identityFeedback, setIdentityFeedback] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const queryKey = ["mobile", "cloud-account-status", session?.baseUrl ?? ""] as const;
  const statusQuery = useQuery({
    enabled: active && Boolean(session?.baseUrl && session?.token),
    queryKey,
    queryFn: () =>
      fetchMobileCloudAccountStatus({
        baseUrl: session!.baseUrl,
        token: session!.token,
        fetchImpl: expoFetch as typeof fetch,
      }),
    retry: 1,
    staleTime: 30_000,
  });

  const resolvedEmail = (
    statusQuery.data?.account.email
    || (session?.user?.username?.includes("@") ? session.user.username : "")
    || ""
  ).trim();

  useEffect(() => {
    if (statusQuery.data?.account.email) {
      onAccountEmailResolved?.(statusQuery.data.account.email);
    }
  }, [onAccountEmailResolved, statusQuery.data?.account.email]);

  useEffect(() => {
    if (!active) {
      setIdentityFeedback(null);
      setSecurityError(null);
      setDeleteModalOpen(false);
      setConfirmEmail("");
      setDeleteError(null);
    }
  }, [active]);

  const unlinkMutation = useMutation({
    mutationFn: async (provider: MobileCloudAuthProvider) => {
      if (!session) throw new Error("Session is not ready");
      return unlinkMobileCloudIdentity({
        baseUrl: session.baseUrl,
        token: session.token,
        provider,
        fetchImpl: expoFetch as typeof fetch,
      });
    },
    onMutate: () => setIdentityFeedback(null),
    onSuccess: (_result, provider) => {
      const label = CLOUD_PROVIDERS.find((item) => item.key === provider)?.label ?? provider;
      setIdentityFeedback({
        kind: "ok",
        message: formatMobileCopy(copy.providerUnlinked, { provider: label }),
      });
      queryClient.setQueryData<MobileCloudAccountStatus | undefined>(queryKey, (previous) =>
        previous
          ? {
              ...previous,
              account: {
                ...previous.account,
                identities: (previous.account.identities ?? []).filter((item) => item.provider !== provider),
              },
            }
          : previous,
      );
    },
    onError: (error) => {
      const message = error instanceof MobileCloudAccountError && error.message
        ? error.message
        : copy.actionFailed;
      setIdentityFeedback({ kind: "error", message });
    },
  });

  const revokeAllMutation = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("Session is not ready");
      return revokeAllMobileCloudSessions({
        baseUrl: session.baseUrl,
        token: session.token,
        fetchImpl: expoFetch as typeof fetch,
      });
    },
    onMutate: () => setSecurityError(null),
    onSuccess: () => {
      onSignOut();
    },
    onError: (error) => {
      const message = error instanceof MobileCloudAccountError && error.message
        ? error.message
        : copy.actionFailed;
      setSecurityError(message);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("Session is not ready");
      return deleteMobileCloudAccount({
        baseUrl: session.baseUrl,
        token: session.token,
        confirmEmail: confirmEmail.trim(),
        fetchImpl: expoFetch as typeof fetch,
      });
    },
    onMutate: () => setDeleteError(null),
    onSuccess: () => {
      setDeleteModalOpen(false);
      setConfirmEmail("");
      onSignOut();
    },
    onError: (error) => {
      if (error instanceof MobileCloudAccountError && error.code === "confirm_email_mismatch") {
        setDeleteError(extra.confirmEmailMismatch);
        return;
      }
      setDeleteError(
        error instanceof MobileCloudAccountError && error.message
          ? error.message
          : copy.actionFailed,
      );
    },
  });

  const identities = statusQuery.data?.account.identities ?? [];
  const linkedByProvider = new Map(identities.map((item) => [item.provider, item]));
  const canUnlink = identities.length > 1;
  const iconColor = resolvedTheme === "dark" ? "#e2e8f0" : "#334155";
  const dangerColor = resolvedTheme === "dark" ? "#fca5a5" : "#dc2626";
  const chevronColor = "#94a3b8";
  const emailMatches = Boolean(
    resolvedEmail && confirmEmail.trim().toLowerCase() === resolvedEmail.toLowerCase(),
  );

  const confirmUnlink = (provider: MobileCloudAuthProvider, label: string) => {
    Alert.alert(
      formatMobileCopy(extra.confirmUnlinkTitle, { provider: label }),
      formatMobileCopy(extra.confirmUnlinkDescription, { provider: label }),
      [
        { text: cancelLabel, style: "cancel" },
        {
          text: extra.unlink,
          style: "destructive",
          onPress: () => unlinkMutation.mutate(provider),
        },
      ],
    );
  };

  const confirmRevokeAll = () => {
    Alert.alert(
      copy.revokeAllConfirmTitle,
      copy.revokeAllConfirmDescription,
      [
        { text: cancelLabel, style: "cancel" },
        {
          text: copy.revokeAllConfirmAction,
          style: "destructive",
          onPress: () => revokeAllMutation.mutate(),
        },
      ],
    );
  };

  const renderProviderIcon = (provider: MobileCloudAuthProvider) => {
    if (provider === "google") return <GoogleLogoIcon size={17} />;
    if (provider === "apple") return <AppleLogoIcon color={iconColor} size={18} />;
    return <GitHubLogoIcon color={iconColor} size={17} />;
  };

  const planSummary = resolveMobileCloudPlanSummary(statusQuery.data, session);
  const quotaBytes = planSummary.storageQuotaBytes;
  const usedBytes = planSummary.storageUsedBytes;
  const formatStorageBytes = (bytes: number): string => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes;
    let idx = 0;
    while (value >= 1024 && idx < units.length - 1) {
      value /= 1024;
      idx += 1;
    }
    const decimals = idx >= 3 ? 2 : idx >= 2 ? 1 : 0;
    return `${value.toFixed(decimals)} ${units[idx]}`;
  };

  const planBadge = (() => {
    switch (planSummary.kind) {
      case "suspended":
        return extra.badgePaused;
      case "readonly":
        return extra.badgeReadOnly;
      case "grace":
        return extra.badgeGrace;
      case "trial":
        return extra.badgeTrial;
      case "ultra":
        return "Ultra";
      case "pro":
        return "Pro";
      default:
        return "EdgeEver Cloud";
    }
  })();

  const planDetail = (() => {
    if (planSummary.kind === "suspended") return extra.pausedDetail;
    if (planSummary.kind === "readonly") {
      return planSummary.dateLabel
        ? formatMobileCopy(extra.readOnlyUntil, { date: planSummary.dateLabel })
        : catalog.accountInfo.instanceReadOnlyNotice;
    }
    if (planSummary.kind === "grace") {
      return planSummary.dateLabel
        ? formatMobileCopy(extra.graceUntil, { date: planSummary.dateLabel })
        : null;
    }
    if (planSummary.kind === "trial") {
      if (planSummary.daysRemaining !== null && planSummary.dateLabel) {
        return formatMobileCopy(extra.trialDetailWithDate, {
          days: planSummary.daysRemaining,
          date: planSummary.dateLabel,
        });
      }
      if (planSummary.dateLabel) {
        return formatMobileCopy(extra.trialDetailDateOnly, { date: planSummary.dateLabel });
      }
      if (planSummary.daysRemaining !== null) {
        return formatMobileCopy(extra.trialDetailDaysOnly, { days: planSummary.daysRemaining });
      }
      return null;
    }
    if (planSummary.dateLabel) {
      if (planSummary.daysRemaining !== null && planSummary.daysRemaining <= 30) {
        return formatMobileCopy(extra.validUntilWithDays, {
          date: planSummary.dateLabel,
          days: planSummary.daysRemaining,
        });
      }
      return formatMobileCopy(extra.validUntil, { date: planSummary.dateLabel });
    }
    return null;
  })();

  const planManagementFootnote = resolvedEmail
    ? formatMobileCopy(extra.planManagementFootnoteWithEmail, { email: resolvedEmail })
    : extra.planManagementFootnote;

  return (
    <View style={styles.root}>
      {/* Workspace Plan Status & Storage Quota (App Store 3.1.1 / Play Billing safe: informational only, no upgrade links) */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionEyebrow}>{extra.sectionWorkspace}</Text>
        <View style={styles.groupedCard}>
          <View style={styles.planRow}>
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{extra.currentPlan}</Text>
              {planDetail ? (
                <Text style={planSummary.isAlert ? styles.planDetailAlert : styles.rowSubtitle}>
                  {planDetail}
                </Text>
              ) : null}
            </View>
            <View style={[styles.planBadge, planSummary.isAlert ? styles.planBadgeAlert : null]}>
              <Text style={[styles.planBadgeText, planSummary.isAlert ? styles.planBadgeTextAlert : null]}>
                {planBadge}
              </Text>
            </View>
          </View>

          {quotaBytes && quotaBytes > 0 ? (() => {
            const used = Math.max(0, usedBytes ?? 0);
            const pct = Math.min(100, Math.round((used / quotaBytes) * 100));
            return (
              <>
                <View style={styles.planDivider} />
                <View style={styles.storageContainer}>
                  <View style={styles.storageHeaderRow}>
                    <Text style={styles.storageLabel}>{catalog.accountInfo.storageUsage}</Text>
                    <Text style={[styles.storageValue, pct >= 100 ? styles.storageValueDanger : null]}>
                      {formatStorageBytes(used)} / {formatStorageBytes(quotaBytes)} ({pct}%)
                    </Text>
                  </View>
                  <View style={styles.storageTrack}>
                    <View
                      style={[
                        styles.storageFill,
                        pct >= 100 ? styles.storageFillDanger : null,
                        { width: `${pct}%` },
                      ]}
                    />
                  </View>
                </View>
              </>
            );
          })() : null}
        </View>
        <Text style={styles.sectionFootnote}>{planManagementFootnote}</Text>
      </View>

      {/* Section 1: Linked Sign-In Methods */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionEyebrow}>{extra.sectionIdentities}</Text>
        <View style={styles.groupedCard}>
          {statusQuery.isPending ? (
            <View style={styles.stateRow}>
              <ActivityIndicator color={iconColor} size="small" />
              <Text style={styles.mutedText}>{copy.loading}</Text>
            </View>
          ) : statusQuery.isError ? (
            <View style={styles.errorContainer}>
              <Text style={styles.errorText}>{copy.loadFailed}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void statusQuery.refetch()}
                style={({ pressed }) => [styles.retryPill, pressed && styles.pressed]}
              >
                <RefreshCw color={iconColor} size={13} />
                <Text style={styles.retryPillText}>{extra.retry}</Text>
              </Pressable>
            </View>
          ) : (
            CLOUD_PROVIDERS.map((provider, index) => {
              const linked = linkedByProvider.get(provider.key);
              const unlinkingThis = unlinkMutation.isPending && unlinkMutation.variables === provider.key;
              return (
                <View key={provider.key}>
                  {index > 0 ? <View style={styles.insetDivider} /> : null}
                  <View style={styles.listRow}>
                    <View style={styles.rowLeft}>
                      <View style={styles.iconTile}>{renderProviderIcon(provider.key)}</View>
                      <View style={styles.flex}>
                        <Text style={styles.rowTitle}>{provider.label}</Text>
                        <Text numberOfLines={1} style={styles.rowSubtitle}>
                          {linked?.email || (linked ? extra.linked : extra.unlinked)}
                        </Text>
                      </View>
                    </View>
                    {linked ? (
                      canUnlink ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={unlinkMutation.isPending}
                          onPress={() => confirmUnlink(provider.key, provider.label)}
                          style={({ pressed }) => [
                            styles.unlinkPill,
                            unlinkMutation.isPending && styles.disabled,
                            pressed && !unlinkMutation.isPending ? styles.pressed : null,
                          ]}
                        >
                          <Text style={styles.unlinkPillText}>
                            {unlinkingThis ? extra.unlinking : extra.unlink}
                          </Text>
                        </Pressable>
                      ) : (
                        <View style={styles.linkedStatus}>
                          <View style={styles.linkedDot} />
                          <Text style={styles.linkedStatusText}>{extra.linked}</Text>
                        </View>
                      )
                    ) : (
                      <Text style={styles.unlinkedLabel}>{extra.unlinked}</Text>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </View>
        <Text style={styles.sectionFootnote}>
          {identityFeedback ? (
            <Text style={identityFeedback.kind === "ok" ? styles.feedbackInlineOk : styles.feedbackInlineError}>
              {identityFeedback.message} ·{" "}
            </Text>
          ) : null}
          {copy.identitiesDescription}
        </Text>
      </View>

      {/* Section 2: Sessions & Account (Native Tappable Grouped Rows) */}
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionEyebrow}>{extra.sectionSecurity}</Text>
        <View style={styles.groupedCard}>
          <Pressable
            accessibilityRole="button"
            disabled={revokeAllMutation.isPending}
            onPress={confirmRevokeAll}
            style={({ pressed }) => [
              styles.listRow,
              revokeAllMutation.isPending && styles.disabled,
              pressed && !revokeAllMutation.isPending ? styles.pressed : null,
            ]}
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconTile}>
                <MonitorSmartphone color={iconColor} size={16} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{copy.revokeAllTitle}</Text>
                <Text numberOfLines={1} style={styles.rowSubtitle}>{copy.revokeAllDescription}</Text>
              </View>
            </View>
            {revokeAllMutation.isPending ? (
              <ActivityIndicator color={iconColor} size="small" />
            ) : (
              <ChevronRight color={chevronColor} size={17} />
            )}
          </Pressable>

          <View style={styles.insetDivider} />

          <Pressable
            accessibilityRole="button"
            disabled={deleteMutation.isPending}
            onPress={() => {
              setConfirmEmail("");
              setDeleteError(null);
              setDeleteModalOpen(true);
            }}
            style={({ pressed }) => [
              styles.listRow,
              deleteMutation.isPending && styles.disabled,
              pressed && !deleteMutation.isPending ? styles.pressed : null,
            ]}
          >
            <View style={styles.rowLeft}>
              <View style={styles.dangerIconTile}>
                <Trash2 color={dangerColor} size={16} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.dangerRowTitle}>{copy.deleteTitle}</Text>
                <Text numberOfLines={1} style={styles.rowSubtitle}>{copy.deleteDescription}</Text>
              </View>
            </View>
            <ChevronRight color={chevronColor} size={17} />
          </Pressable>
        </View>
        {securityError ? <Text style={styles.sectionError}>{securityError}</Text> : null}
      </View>

      {/* Delete Account Confirmation Modal (App Store 5.1.1(v)) */}
      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!deleteMutation.isPending) setDeleteModalOpen(false);
        }}
        statusBarTranslucent
        transparent
        visible={deleteModalOpen}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{copy.deleteConfirmTitle}</Text>
              <Text style={styles.modalDescription}>
                {resolvedEmail
                  ? formatMobileCopy(copy.deleteConfirmDescription, { email: resolvedEmail })
                  : copy.deleteDescription}
              </Text>
            </View>

            {resolvedEmail ? (
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                editable={!deleteMutation.isPending}
                keyboardType="email-address"
                onChangeText={(value) => {
                  setConfirmEmail(value);
                  setDeleteError(null);
                }}
                placeholder={resolvedEmail}
                placeholderTextColor="#94a3b8"
                style={styles.modalInput}
                value={confirmEmail}
              />
            ) : (
              <View style={styles.stateRowCompact}>
                <ActivityIndicator color={iconColor} size="small" />
                <Text style={styles.mutedText}>{copy.loading}</Text>
              </View>
            )}

            {deleteError ? <Text style={styles.errorText}>{deleteError}</Text> : null}

            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                disabled={deleteMutation.isPending}
                onPress={() => setDeleteModalOpen(false)}
                style={({ pressed }) => [
                  styles.modalCancelButton,
                  deleteMutation.isPending && styles.disabled,
                  pressed && !deleteMutation.isPending ? styles.pressed : null,
                ]}
              >
                <Text style={styles.modalCancelText}>{cancelLabel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={!emailMatches || deleteMutation.isPending}
                onPress={() => deleteMutation.mutate()}
                style={({ pressed }) => [
                  styles.modalDeleteButton,
                  (!emailMatches || deleteMutation.isPending) && styles.disabled,
                  pressed && emailMatches && !deleteMutation.isPending ? styles.pressed : null,
                ]}
              >
                {deleteMutation.isPending ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : null}
                <Text style={styles.modalDeleteText}>
                  {deleteMutation.isPending ? copy.deleting : copy.deleteConfirmAction}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const baseCloudAccountStyles = StyleSheet.create({
  root: { gap: 20 },
  sectionBlock: { gap: 0 },
  sectionEyebrow: {
    color: "#64748b",
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 8,
    paddingHorizontal: 6,
  },
  groupedCard: {
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 16,
    borderWidth: 1,
    elevation: 1,
    overflow: "hidden",
    shadowColor: "#0f172a",
    shadowOffset: { height: 1, width: 0 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  sectionFootnote: {
    color: "#94a3b8",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 8,
    paddingHorizontal: 6,
  },
  sectionError: {
    color: "#dc2626",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 8,
    paddingHorizontal: 6,
  },
  stateRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    padding: 16,
  },
  stateRowCompact: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    paddingVertical: 6,
  },
  mutedText: { color: "#64748b", fontSize: 13 },
  errorContainer: { gap: 10, padding: 16 },
  errorText: { color: "#dc2626", fontSize: 13, lineHeight: 19 },
  feedbackInlineOk: { color: "#334155", fontWeight: "600" },
  feedbackInlineError: { color: "#dc2626", fontWeight: "600" },
  retryPill: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: "#f1f5f9",
    borderRadius: 999,
    flexDirection: "row",
    gap: 6,
    height: 32,
    paddingHorizontal: 12,
  },
  retryPillText: { color: "#334155", fontSize: 12, fontWeight: "600" },
  listRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  insetDivider: {
    backgroundColor: "#f1f5f9",
    height: StyleSheet.hairlineWidth,
    marginLeft: 60,
  },
  rowLeft: { alignItems: "center", flex: 1, flexDirection: "row", gap: 12, minWidth: 0 },
  flex: { flex: 1, minWidth: 0 },
  iconTile: {
    alignItems: "center",
    backgroundColor: "#f1f5f9",
    borderRadius: 10,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  dangerIconTile: {
    alignItems: "center",
    backgroundColor: "#fef2f2",
    borderRadius: 10,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  rowTitle: { color: "#0f172a", fontSize: 14, fontWeight: "600" },
  dangerRowTitle: { color: "#dc2626", fontSize: 14, fontWeight: "600" },
  rowSubtitle: { color: "#64748b", fontSize: 12, marginTop: 2 },
  unlinkPill: {
    alignItems: "center",
    backgroundColor: "#f1f5f9",
    borderRadius: 999,
    height: 30,
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  unlinkPillText: { color: "#334155", fontSize: 12, fontWeight: "600" },
  linkedStatus: { alignItems: "center", flexDirection: "row", gap: 6 },
  linkedDot: { backgroundColor: "#334155", borderRadius: 999, height: 6, width: 6 },
  linkedStatusText: { color: "#64748b", fontSize: 12, fontWeight: "500" },
  unlinkedLabel: { color: "#94a3b8", fontSize: 12, fontWeight: "500" },
  modalBackdrop: {
    alignItems: "center",
    backgroundColor: "rgba(15, 23, 42, 0.46)",
    flex: 1,
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 20,
    borderWidth: 1,
    gap: 14,
    maxWidth: 400,
    padding: 20,
    width: "100%",
  },
  modalHeader: { gap: 6 },
  modalTitle: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  modalDescription: { color: "#64748b", fontSize: 13, lineHeight: 20 },
  modalInput: {
    backgroundColor: "#f8fafc",
    borderColor: "#cbd5e1",
    borderRadius: 12,
    borderWidth: 1,
    color: "#0f172a",
    fontSize: 14,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 2,
  },
  modalCancelButton: {
    alignItems: "center",
    backgroundColor: "#f1f5f9",
    borderRadius: 12,
    flex: 1,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 14,
  },
  modalCancelText: { color: "#334155", fontSize: 14, fontWeight: "600" },
  modalDeleteButton: {
    alignItems: "center",
    backgroundColor: "#e11d48",
    borderRadius: 12,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 14,
  },
  modalDeleteText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
  disabled: { opacity: 0.42 },
  pressed: { opacity: 0.72 },
  planRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  planDivider: {
    backgroundColor: "#f1f5f9",
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
  },
  planDetailAlert: { color: "#dc2626", fontSize: 12, marginTop: 2 },
  planBadge: {
    backgroundColor: "#f1f5f9",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  planBadgeAlert: { backgroundColor: "#fef2f2" },
  planBadgeText: { color: "#334155", fontSize: 12, fontWeight: "600" },
  planBadgeTextAlert: { color: "#dc2626" },
  storageContainer: { gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  storageHeaderRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  storageLabel: { color: "#64748b", fontSize: 13, fontWeight: "500" },
  storageValue: { color: "#0f172a", fontSize: 12, fontWeight: "600" },
  storageValueDanger: { color: "#dc2626" },
  storageTrack: { backgroundColor: "#e2e8f0", borderRadius: 999, height: 6, overflow: "hidden", width: "100%" },
  storageFill: { backgroundColor: "#2a3037", borderRadius: 999, height: "100%" },
  storageFillDanger: { backgroundColor: "#dc2626" },
});

let styles = baseCloudAccountStyles;
let cloudAccountStylesTheme: MobileResolvedTheme = "light";

const refreshCloudAccountStyles = (theme: MobileResolvedTheme) => {
  if (cloudAccountStylesTheme !== theme) {
    styles = resolveMobileThemeStyles(baseCloudAccountStyles, theme);
    cloudAccountStylesTheme = theme;
  }
};
