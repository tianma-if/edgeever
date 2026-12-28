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

  const quotaBytes = session?.storageQuotaBytes ?? null;
  const usedBytes = session?.storageUsedBytes ?? null;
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

  return (
    <View style={styles.root}>
      {/* Optional Storage Quota Usage (App Store 3.1.1 safe: informational only, no upgrade links) */}
      {quotaBytes && quotaBytes > 0 ? (() => {
        const used = Math.max(0, usedBytes ?? 0);
        const pct = Math.min(100, Math.round((used / quotaBytes) * 100));
        return (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionEyebrow}>{catalog.accountInfo.storageUsage}</Text>
            <View style={styles.groupedCard}>
              <View style={styles.storageContainer}>
                <View style={styles.storageHeaderRow}>
                  <Text style={styles.rowTitle}>
                    {formatStorageBytes(used)} / {formatStorageBytes(quotaBytes)}
                  </Text>
                  <Text style={styles.rowSubtitle}>{pct}%</Text>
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
                {session?.readOnly ? (
                  <Text style={styles.rowSubtitle}>{catalog.accountInfo.instanceReadOnlyNotice}</Text>
                ) : null}
              </View>
            </View>
          </View>
        );
      })() : session?.readOnly ? (
        <View style={styles.sectionBlock}>
          <View style={styles.groupedCard}>
            <View style={styles.storageContainer}>
              <Text style={styles.rowSubtitle}>{catalog.accountInfo.instanceReadOnlyNotice}</Text>
            </View>
          </View>
        </View>
      ) : null}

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
  storageContainer: { gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  storageHeaderRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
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
