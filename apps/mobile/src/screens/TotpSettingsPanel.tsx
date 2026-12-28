import type { TotpReauthInput, TotpSetupResponse } from "@edgeever/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { ActivityIndicator, ChevronRight, RefreshCw, RotateCcw, ShieldCheck, X } from "../components/icons";
import { Pressable, Text } from "../components/LocalizedText";
import {
  TotpBindStep,
  TotpCodeInput,
  TotpLinkButton,
  TotpPasswordInput,
  TotpPrimaryButton,
  TotpRecoveryCodeInput,
  TotpRecoveryCodesStep,
  TotpSecondaryButton,
  TotpStepProgress,
  useTwoFactorCopy,
} from "../components/TotpFlowParts";
import { formatMobileCopy } from "../lib/mobile-locale";
import { resolveMobileThemeStyles, useMobileTheme, type MobileResolvedTheme } from "../lib/mobile-theme";
import {
  getTotpErrorKey,
  getTotpUnavailableKey,
  isCompleteTotpCode,
  isPlausibleRecoveryCode,
  type TwoFactorCopyKey,
} from "../lib/mobile-totp";
import { useSession } from "../lib/session";

export const TOTP_STATUS_QUERY_KEY = ["auth", "totp-status"] as const;

type FlowKind = "enable" | "rebind" | "regenerate" | "disable";
type FlowStep = "identity" | "bind" | "codes";
type Flow = {
  kind: FlowKind;
  step: FlowStep;
  setup?: TotpSetupResponse;
  recoveryCodes?: string[];
  /** Batch of the codes on screen; confirm names it so a flow replaced elsewhere is refused. */
  batchId?: string;
};

const stepIndex = (flow: Flow) => (flow.step === "identity" ? 0 : flow.step === "bind" ? 1 : flow.kind === "regenerate" ? 1 : 2);

export const TotpSettingsPanel = ({ active }: { active: boolean }) => {
  const { resolvedTheme } = useMobileTheme();
  refreshTotpSettingsThemeStyles(resolvedTheme);
  const { locale, t } = useTwoFactorCopy();
  const { client, finishMfaRebind } = useSession();
  const queryClient = useQueryClient();
  const [flow, setFlow] = useState<Flow | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [bindCode, setBindCode] = useState("");
  const [saved, setSaved] = useState(false);
  const [errorKey, setErrorKey] = useState<TwoFactorCopyKey | null>(null);
  const [successKey, setSuccessKey] = useState<TwoFactorCopyKey | null>(null);

  const statusQuery = useQuery({
    enabled: Boolean(client) && active,
    queryKey: TOTP_STATUS_QUERY_KEY,
    queryFn: () => client!.getTotpStatus(),
  });

  const resetFlow = (next: Flow | null) => {
    setFlow(next);
    setPassword("");
    setCode("");
    setRecoveryCode("");
    setUseRecovery(false);
    setBindCode("");
    setSaved(false);
    setErrorKey(null);
  };

  useEffect(() => {
    if (!active) {
      resetFlow(null);
      setSuccessKey(null);
    }
  }, [active]);

  const reauth = (): TotpReauthInput => (useRecovery ? { password, recoveryCode } : { password, code });

  const fail = (error: unknown) => {
    const key = getTotpErrorKey(error);
    if (key === "errorSetupExpired" && flow) {
      // Pending state is inert after expiry: start the same flow over.
      resetFlow({ kind: flow.kind, step: "identity" });
    }
    setErrorKey(key);
  };

  const identityMutation = useMutation({
    mutationFn: async (current: Flow) => {
      if (!client) throw new Error("Client is not ready");
      if (current.kind === "enable") return { setup: await client.startTotpSetup({ password }) };
      if (current.kind === "rebind") return { setup: await client.startTotpSetup(reauth()) };
      if (current.kind === "regenerate") {
        const generated = await client.regenerateRecoveryCodes(reauth());
        return { codes: generated.recoveryCodes, batchId: generated.batchId };
      }
      await client.disableTotp(reauth());
      return {};
    },
    onMutate: () => setErrorKey(null),
    onSuccess: (result, current) => {
      if (current.kind === "disable") {
        resetFlow(null);
        setSuccessKey("disabledToast");
        void queryClient.invalidateQueries({ queryKey: TOTP_STATUS_QUERY_KEY });
        return;
      }
      setPassword("");
      setCode("");
      setRecoveryCode("");
      if (result.setup) setFlow({ ...current, step: "bind", setup: result.setup });
      else setFlow({ ...current, step: "codes", recoveryCodes: result.codes, batchId: result.batchId });
    },
    onError: fail,
  });

  const verifyMutation = useMutation({
    mutationFn: async () => {
      if (!client) throw new Error("Client is not ready");
      if (!flow?.setup) throw new Error("Setup is not ready");
      return client.verifyTotpSetup({ setupId: flow.setup.setupId, code: bindCode });
    },
    onMutate: () => setErrorKey(null),
    onSuccess: (result) => {
      setFlow((current) => (
        current ? { ...current, step: "codes", recoveryCodes: result.recoveryCodes, batchId: result.batchId } : current
      ));
      setSaved(false);
    },
    onError: fail,
  });

  const confirmMutation = useMutation({
    mutationFn: async (current: Flow) => {
      if (!client) throw new Error("Client is not ready");
      if (!current.batchId) throw new Error("Recovery codes are not ready");
      if (current.kind === "regenerate") {
        await client.confirmRecoveryCodes({ batchId: current.batchId });
        return;
      }
      const result = await client.confirmTotpSetup({ batchId: current.batchId });
      // Only a restricted session rotates; keep the token logic in one place anyway.
      if (result.sessionToken) await finishMfaRebind(result.sessionToken);
    },
    onMutate: () => setErrorKey(null),
    onSuccess: (_result, current) => {
      resetFlow(null);
      setSuccessKey(current.kind === "enable" ? "enabledToast" : current.kind === "rebind" ? "reboundToast" : "codesReplacedToast");
      void queryClient.invalidateQueries({ queryKey: TOTP_STATUS_QUERY_KEY });
    },
    onError: fail,
  });

  const startFlow = (kind: FlowKind) => {
    setSuccessKey(null);
    resetFlow({ kind, step: "identity" });
  };

  const status = statusQuery.data;
  const busy = identityMutation.isPending || verifyMutation.isPending || confirmMutation.isPending;
  const secondFactorReady = useRecovery ? isPlausibleRecoveryCode(recoveryCode) : isCompleteTotpCode(code);
  const identityReady = Boolean(password) && (flow?.kind === "enable" || secondFactorReady);
  const iconColor = resolvedTheme === "dark" ? "#e2e8f0" : "#334155";
  const dangerColor = resolvedTheme === "dark" ? "#fca5a5" : "#dc2626";
  const statusDotColor = resolvedTheme === "dark" ? "#e2e8f0" : "#334155";
  const chevronColor = "#94a3b8";

  if (!status) {
    return (
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionEyebrowStandalone}>{t.title}</Text>
        <View style={styles.groupedCard}>
          {statusQuery.isError ? (
            <View style={styles.errorContainer}>
              <Text style={styles.error}>{t[getTotpErrorKey(statusQuery.error)]}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void statusQuery.refetch()}
                style={({ pressed }) => [styles.retryPill, pressed && styles.pressed]}
              >
                <RefreshCw color={iconColor} size={13} />
                <Text style={styles.retryPillText}>重试</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.stateRow}>
              <ActivityIndicator color={iconColor} size="small" />
            </View>
          )}
        </View>
      </View>
    );
  }

  const unavailableKey = getTotpUnavailableKey(status);
  const errorView = errorKey ? <Text accessibilityLiveRegion="polite" style={styles.error}>{t[errorKey]}</Text> : null;

  const renderIdentity = (current: Flow) => {
    const description = current.kind === "rebind"
      ? t.rebindDescription
      : current.kind === "regenerate"
        ? t.regenerateDescription
        : current.kind === "disable"
          ? t.disableDescription
          : null;
    const confirmLabel = current.kind === "disable" ? t.disable : t.continue;
    const submit = () => {
      if (identityReady && !busy) identityMutation.mutate(current);
    };
    return (
      <View style={styles.stack}>
        {description ? <Text style={styles.modalDescription}>{description}</Text> : null}
        <TotpPasswordInput label={t.currentPassword} onChangeText={setPassword} value={password} />
        {current.kind === "enable" ? null : useRecovery ? (
          <>
            <TotpRecoveryCodeInput hint={t.recoveryCodeHint} label={t.recoveryCode} onChangeText={setRecoveryCode} onSubmit={submit} value={recoveryCode} />
            <TotpLinkButton label={t.useCode} onPress={() => { setUseRecovery(false); setRecoveryCode(""); }} />
          </>
        ) : (
          <>
            <TotpCodeInput label={t.code} onChangeText={setCode} onSubmit={submit} value={code} />
            <TotpLinkButton label={t.useRecoveryCode} onPress={() => { setUseRecovery(true); setCode(""); }} />
          </>
        )}
        {errorView}
        <TotpPrimaryButton danger={current.kind === "disable"} disabled={!identityReady} label={confirmLabel} loading={identityMutation.isPending} onPress={submit} />
        <TotpSecondaryButton disabled={busy} label={t.cancel} onPress={() => resetFlow(null)} />
      </View>
    );
  };

  const renderFlowModal = () => {
    if (!flow) return null;
    const steps = flow.kind === "enable"
      ? [t.stepVerify, t.stepBind, t.stepCodes]
      : flow.kind === "rebind"
        ? [t.stepVerify, t.stepBindNew, t.stepNewCodes]
        : flow.kind === "regenerate"
          ? [t.stepVerify, t.stepNewCodes]
          : null;
    const title = flow.kind === "enable"
      ? t.enable
      : flow.kind === "rebind"
        ? t.rebind
        : flow.kind === "regenerate"
          ? t.regenerate
          : t.disable;

    return (
      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!busy) resetFlow(null);
        }}
        statusBarTranslucent
        transparent
        visible
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text numberOfLines={1} style={styles.modalTitle}>{title}</Text>
              <Pressable
                accessibilityLabel={t.cancel}
                accessibilityRole="button"
                disabled={busy}
                hitSlop={8}
                onPress={() => resetFlow(null)}
                style={({ pressed }) => [
                  styles.modalCloseButton,
                  busy && styles.disabled,
                  pressed && !busy ? styles.pressed : null,
                ]}
              >
                <X color="#64748b" size={18} />
              </Pressable>
            </View>
            <ScrollView
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {steps ? <TotpStepProgress current={stepIndex(flow)} steps={steps} /> : null}
              {flow.step === "identity" ? renderIdentity(flow) : null}
              {flow.step === "bind" && flow.setup ? (
                <View style={styles.stack}>
                  <TotpBindStep
                    code={bindCode}
                    onCodeChange={setBindCode}
                    onSubmit={() => { if (isCompleteTotpCode(bindCode) && !busy) verifyMutation.mutate(); }}
                    setup={flow.setup}
                  />
                  {errorView}
                  <TotpPrimaryButton disabled={!isCompleteTotpCode(bindCode)} label={t.verifyAndContinue} loading={verifyMutation.isPending} onPress={() => verifyMutation.mutate()} />
                  <TotpSecondaryButton disabled={busy} label={t.cancel} onPress={() => resetFlow(null)} />
                </View>
              ) : null}
              {flow.step === "codes" && flow.recoveryCodes ? (
                <View style={styles.stack}>
                  <TotpRecoveryCodesStep
                    codes={flow.recoveryCodes}
                    note={flow.kind === "enable" ? t.enableNote : flow.kind === "rebind" ? t.deleteOldEntry : undefined}
                    onSavedChange={setSaved}
                    saved={saved}
                  />
                  {errorView}
                  <TotpPrimaryButton
                    disabled={!saved}
                    label={flow.kind === "enable" ? t.enableConfirm : flow.kind === "rebind" ? t.rebindConfirm : t.replaceConfirm}
                    loading={confirmMutation.isPending}
                    onPress={() => confirmMutation.mutate(flow)}
                  />
                  <TotpSecondaryButton disabled={busy} label={t.cancel} onPress={() => resetFlow(null)} />
                </View>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    );
  };

  const footnoteText = status.enabled
    ? (unavailableKey
        ? t[unavailableKey]
        : formatMobileCopy(t.enabledSummary, {
            date: status.enabledAt ? new Date(status.enabledAt).toLocaleDateString(locale) : "—",
            count: status.recoveryCodesRemaining,
          }))
    : (unavailableKey ? t[unavailableKey] : t.description);

  return (
    <View style={styles.sectionBlock}>
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionEyebrow}>{t.title}</Text>
        {status.enabled ? (
          <View style={styles.statusPill}>
            <View style={[styles.statusDot, { backgroundColor: statusDotColor }]} />
            <Text style={styles.statusPillText}>{t.statusOn}</Text>
          </View>
        ) : (
          <Text style={styles.statusOffText}>{t.statusOff}</Text>
        )}
      </View>
      <View style={styles.groupedCard}>
        {status.enabled ? (
          unavailableKey ? (
            <View style={styles.noticeRow}>
              <View style={styles.iconTile}>
                <ShieldCheck color={iconColor} size={16} />
              </View>
              <Text style={styles.noticeText}>{t[unavailableKey]}</Text>
            </View>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() => startFlow("rebind")}
                style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
              >
                <View style={styles.rowLeft}>
                  <View style={styles.iconTile}>
                    <RefreshCw color={iconColor} size={15} />
                  </View>
                  <Text style={styles.rowTitle}>{t.rebind}</Text>
                </View>
                <ChevronRight color={chevronColor} size={17} />
              </Pressable>
              <View style={styles.insetDivider} />
              <Pressable
                accessibilityRole="button"
                onPress={() => startFlow("regenerate")}
                style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
              >
                <View style={styles.rowLeft}>
                  <View style={styles.iconTile}>
                    <RotateCcw color={iconColor} size={15} />
                  </View>
                  <Text style={styles.rowTitle}>{t.regenerate}</Text>
                </View>
                <ChevronRight color={chevronColor} size={17} />
              </Pressable>
              <View style={styles.insetDivider} />
              <Pressable
                accessibilityRole="button"
                onPress={() => startFlow("disable")}
                style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
              >
                <View style={styles.rowLeft}>
                  <View style={styles.dangerIconTile}>
                    <X color={dangerColor} size={16} />
                  </View>
                  <Text style={styles.dangerRowTitle}>{t.disable}</Text>
                </View>
                <ChevronRight color={chevronColor} size={17} />
              </Pressable>
            </>
          )
        ) : unavailableKey ? (
          <View style={styles.noticeRow}>
            <View style={styles.iconTile}>
              <ShieldCheck color={iconColor} size={16} />
            </View>
            <Text style={styles.noticeText}>{t[unavailableKey]}</Text>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => startFlow("enable")}
            style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconTile}>
                <ShieldCheck color={iconColor} size={16} />
              </View>
              <Text style={styles.rowTitle}>{t.enable}</Text>
            </View>
            <ChevronRight color={chevronColor} size={17} />
          </Pressable>
        )}
      </View>
      {!unavailableKey || (successKey && !flow) ? (
        <Text style={styles.sectionFootnote}>
          {successKey && !flow ? (
            <Text style={styles.feedbackInlineOk}>{t[successKey]}{!unavailableKey ? " · " : ""}</Text>
          ) : null}
          {!unavailableKey ? footnoteText : null}
        </Text>
      ) : null}
      {renderFlowModal()}
    </View>
  );
};

const baseTotpSettingsStyles = StyleSheet.create({
  sectionBlock: { gap: 0 },
  sectionHeaderRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
    paddingHorizontal: 6,
  },
  sectionEyebrow: {
    color: "#64748b",
    fontSize: 12,
    fontWeight: "600",
  },
  sectionEyebrowStandalone: {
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
  stateRow: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 56,
    padding: 16,
  },
  errorContainer: { gap: 10, padding: 16 },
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
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  noticeRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  noticeText: {
    color: "#64748b",
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  insetDivider: {
    backgroundColor: "#f1f5f9",
    height: StyleSheet.hairlineWidth,
    marginLeft: 60,
  },
  rowLeft: { alignItems: "center", flex: 1, flexDirection: "row", gap: 12, minWidth: 0 },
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
  statusPill: {
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
  },
  statusDot: { borderRadius: 999, height: 6, width: 6 },
  statusPillText: { color: "#334155", fontSize: 12, fontWeight: "600" },
  statusOffText: { color: "#94a3b8", fontSize: 12, fontWeight: "500" },
  sectionFootnote: {
    color: "#94a3b8",
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
    paddingHorizontal: 6,
  },
  feedbackInlineOk: { color: "#334155", fontWeight: "600" },
  stack: { gap: 12 },
  error: { color: "#dc2626", fontSize: 13, lineHeight: 19 },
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
    maxHeight: "88%",
    maxWidth: 420,
    padding: 20,
    width: "100%",
  },
  modalHeaderRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    marginBottom: 14,
  },
  modalTitle: { color: "#0f172a", flex: 1, fontSize: 16, fontWeight: "700" },
  modalCloseButton: {
    alignItems: "center",
    borderRadius: 999,
    height: 30,
    justifyContent: "center",
    width: 30,
  },
  modalScrollContent: { gap: 14 },
  modalDescription: { color: "#64748b", fontSize: 13, lineHeight: 19 },
  disabled: { opacity: 0.42 },
  pressed: { opacity: 0.72 },
});

let styles = baseTotpSettingsStyles;
let totpSettingsStylesTheme: MobileResolvedTheme = "light";

const refreshTotpSettingsThemeStyles = (theme: MobileResolvedTheme) => {
  if (totpSettingsStylesTheme !== theme) {
    styles = resolveMobileThemeStyles(baseTotpSettingsStyles, theme);
    totpSettingsStylesTheme = theme;
  }
};
