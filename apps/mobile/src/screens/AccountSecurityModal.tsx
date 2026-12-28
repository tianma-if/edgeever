import { ApiRequestError } from "@edgeever/client/mobile";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  StyleSheet,
  View,
} from "react-native";
import { ActivityIndicator, ChevronRight, KeyRound, X } from "../components/icons";
import { Pressable, Text, TextInput } from "../components/LocalizedText";
import { getMobileCatalog, useMobileLocale, type MobileLocale } from "../lib/mobile-locale";
import { resolveMobileThemeStyles, useMobileTheme, type MobileResolvedTheme } from "../lib/mobile-theme";
import { useSession } from "../lib/session";
import { TotpSettingsPanel } from "./TotpSettingsPanel";

const SECURITY_SECTION_LABEL: Record<MobileLocale, string> = {
  "zh-CN": "登录安全",
  "zh-TW": "登入安全",
  "en-US": "Sign-in security",
  ja: "ログインセキュリティ",
  es: "Seguridad de acceso",
  de: "Anmeldesicherheit",
  fr: "Sécurité de connexion",
  pl: "Bezpieczeństwo logowania",
  ru: "Безопасность входа",
};

export const AccountSecurityPanel = ({
  active,
}: {
  active: boolean;
}) => {
  const { resolvedTheme } = useMobileTheme();
  refreshAccountSecurityThemeStyles(resolvedTheme);
  const { resolvedLocale } = useMobileLocale();
  const catalog = getMobileCatalog(resolvedLocale);
  const copy = catalog.password;
  const cancelLabel = catalog.common.cancel;
  const sectionLabel = SECURITY_SECTION_LABEL[resolvedLocale] ?? SECURITY_SECTION_LABEL["en-US"];
  const { client } = useSession();

  const [modalOpen, setModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordChanged, setPasswordChanged] = useState(false);

  const newPasswordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmPasswordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const passwordMutation = useMutation({
    mutationFn: async () => {
      if (!client) throw new Error("Client is not ready");
      if (newPassword.length < 8) throw new Error(copy.newPasswordTooShort);
      if (newPassword !== confirmPassword) throw new Error(copy.passwordMismatch);
      return client.changePassword({ currentPassword, newPassword, confirmPassword });
    },
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setModalOpen(false);
      setPasswordChanged(true);
    },
  });

  const closeModal = () => {
    if (passwordMutation.isPending) return;
    setModalOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    passwordMutation.reset();
  };

  const openModal = () => {
    setPasswordChanged(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    passwordMutation.reset();
    setModalOpen(true);
  };

  useEffect(() => {
    if (!active) {
      setModalOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordChanged(false);
      passwordMutation.reset();
    }
  }, [active]);

  const errorMessage = (error: unknown) => {
    if (error instanceof ApiRequestError && error.code === "invalid_current_password") {
      return copy.currentPasswordIncorrect;
    }
    return error instanceof Error ? error.message : copy.changeFailed;
  };

  const iconColor = resolvedTheme === "dark" ? "#dddddf" : "#363c44";
  const inputSelectionColor = resolvedTheme === "dark" ? "#f2f2f2" : "#2a3037";
  const canSubmit = Boolean(currentPassword && newPassword && confirmPassword) && !passwordMutation.isPending;

  return (
    <View style={styles.root}>
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionEyebrow}>{sectionLabel}</Text>
        <View style={styles.groupedCard}>
          <Pressable
            accessibilityRole="button"
            onPress={openModal}
            style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
          >
            <View style={styles.rowLeft}>
              <View style={styles.iconTile}>
                <KeyRound color={iconColor} size={16} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{copy.title}</Text>
                <Text style={styles.rowSubtitle}>{copy.description}</Text>
              </View>
            </View>
            <ChevronRight color="#94a3b8" size={17} />
          </Pressable>
        </View>
        {passwordChanged ? (
          <Text accessibilityLiveRegion="polite" style={styles.sectionFeedback}>
            {copy.changed}
          </Text>
        ) : null}
      </View>

      <TotpSettingsPanel active={active} />

      <Modal
        animationType="fade"
        onRequestClose={closeModal}
        statusBarTranslucent
        transparent
        visible={modalOpen}
      >
        <KeyboardAvoidingView
          behavior="padding"
          style={styles.modalBackdrop}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>{copy.title}</Text>
              <Pressable
                accessibilityLabel={cancelLabel}
                accessibilityRole="button"
                disabled={passwordMutation.isPending}
                hitSlop={10}
                onPress={closeModal}
                style={({ pressed }) => [
                  styles.modalCloseButton,
                  passwordMutation.isPending && styles.disabled,
                  pressed && !passwordMutation.isPending ? styles.pressed : null,
                ]}
              >
                <X color="#64748b" size={18} />
              </Pressable>
            </View>
            <Text style={styles.modalDescription}>
              修改后会保留当前设备登录，并退出其他设备上的登录会话。
            </Text>

            <View style={styles.fieldGroup}>
              <View style={styles.field}>
                <Text style={styles.label}>{copy.currentPassword}</Text>
                <TextInput
                  accessibilityLabel={copy.currentPassword}
                  autoCapitalize="none"
                  autoComplete="current-password"
                  autoCorrect={false}
                  blurOnSubmit={false}
                  editable={!passwordMutation.isPending}
                  onChangeText={(value) => {
                    setCurrentPassword(value);
                    if (passwordMutation.error) passwordMutation.reset();
                  }}
                  onSubmitEditing={() => newPasswordRef.current?.focus()}
                  placeholder="••••••••"
                  placeholderTextColor="#94a3b8"
                  returnKeyType="next"
                  secureTextEntry
                  selectionColor={inputSelectionColor}
                  style={styles.modalInput}
                  textContentType="password"
                  value={currentPassword}
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{copy.newPassword}</Text>
                <TextInput
                  accessibilityLabel={copy.newPassword}
                  autoCapitalize="none"
                  autoComplete="new-password"
                  autoCorrect={false}
                  blurOnSubmit={false}
                  editable={!passwordMutation.isPending}
                  onChangeText={(value) => {
                    setNewPassword(value);
                    if (passwordMutation.error) passwordMutation.reset();
                  }}
                  onSubmitEditing={() => confirmPasswordRef.current?.focus()}
                  placeholder="••••••••"
                  placeholderTextColor="#94a3b8"
                  ref={newPasswordRef}
                  returnKeyType="next"
                  secureTextEntry
                  selectionColor={inputSelectionColor}
                  style={styles.modalInput}
                  textContentType="newPassword"
                  value={newPassword}
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{copy.confirmPassword}</Text>
                <TextInput
                  accessibilityLabel={copy.confirmPassword}
                  autoCapitalize="none"
                  autoComplete="new-password"
                  autoCorrect={false}
                  editable={!passwordMutation.isPending}
                  onChangeText={(value) => {
                    setConfirmPassword(value);
                    if (passwordMutation.error) passwordMutation.reset();
                  }}
                  onSubmitEditing={() => {
                    if (canSubmit) passwordMutation.mutate();
                  }}
                  placeholder="••••••••"
                  placeholderTextColor="#94a3b8"
                  ref={confirmPasswordRef}
                  returnKeyType="done"
                  secureTextEntry
                  selectionColor={inputSelectionColor}
                  style={styles.modalInput}
                  textContentType="newPassword"
                  value={confirmPassword}
                />
              </View>
            </View>

            {passwordMutation.error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {errorMessage(passwordMutation.error)}
              </Text>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                disabled={passwordMutation.isPending}
                onPress={closeModal}
                style={({ pressed }) => [
                  styles.modalCancelButton,
                  passwordMutation.isPending && styles.disabled,
                  pressed && !passwordMutation.isPending ? styles.pressed : null,
                ]}
              >
                <Text style={styles.modalCancelText}>{cancelLabel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSubmit, busy: passwordMutation.isPending }}
                disabled={!canSubmit}
                onPress={() => passwordMutation.mutate()}
                style={({ pressed }) => [
                  styles.modalConfirmButton,
                  !canSubmit && styles.disabled,
                  pressed && canSubmit ? styles.pressed : null,
                ]}
              >
                {passwordMutation.isPending ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : null}
                <Text style={styles.modalConfirmText}>
                  {passwordMutation.isPending ? copy.changing : copy.change}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const baseAccountSecurityStyles = StyleSheet.create({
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
    overflow: "hidden",
    shadowColor: "#2a3037",
    shadowOffset: { height: 1, width: 0 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
  },
  listRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 12,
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
  rowTitle: { color: "#2a3037", fontSize: 14, fontWeight: "600" },
  rowSubtitle: { color: "#64748b", fontSize: 12, lineHeight: 17, marginTop: 2 },
  sectionFeedback: {
    color: "#363c44",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
    marginTop: 8,
    paddingHorizontal: 6,
  },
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
    maxWidth: 420,
    padding: 20,
    width: "100%",
  },
  modalHeaderRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  modalTitle: { color: "#2a3037", fontSize: 16, fontWeight: "700" },
  modalCloseButton: {
    alignItems: "center",
    borderRadius: 999,
    height: 30,
    justifyContent: "center",
    width: 30,
  },
  modalDescription: { color: "#64748b", fontSize: 13, lineHeight: 19, marginTop: -6 },
  fieldGroup: { gap: 12 },
  field: { gap: 6 },
  label: { color: "#363c44", fontSize: 13, fontWeight: "600" },
  modalInput: {
    backgroundColor: "#f8fafc",
    borderColor: "#cbd5e1",
    borderRadius: 12,
    borderWidth: 1,
    color: "#2a3037",
    fontSize: 14,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  error: { color: "#dc2626", fontSize: 13, lineHeight: 19 },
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
  modalCancelText: { color: "#363c44", fontSize: 14, fontWeight: "600" },
  modalConfirmButton: {
    alignItems: "center",
    backgroundColor: "#2a3037",
    borderRadius: 12,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 14,
  },
  modalConfirmText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
  disabled: { opacity: 0.42 },
  pressed: { opacity: 0.72 },
});

let styles = baseAccountSecurityStyles;
let accountSecurityStylesTheme: MobileResolvedTheme = "light";

const refreshAccountSecurityThemeStyles = (theme: MobileResolvedTheme) => {
  if (accountSecurityStylesTheme !== theme) {
    styles = resolveMobileThemeStyles(baseAccountSecurityStyles, theme);
    accountSecurityStylesTheme = theme;
  }
};
