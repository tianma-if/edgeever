import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { getMfaChallenge } from "@edgeever/client/mobile";
import { PUBLIC_DEMO_INSTANCE_URL, type MfaChallenge } from "@edgeever/shared/mobile-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Defs, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { ActivityIndicator, ChevronLeft, GitHub, Server } from "../components/icons";
import { Pressable, Text, TextInput } from "../components/LocalizedText";
import { AppleLogoIcon, GitHubLogoIcon, GoogleLogoIcon } from "../components/OAuthProviderIcons";
import {
  TotpCodeInput,
  TotpLinkButton,
  TotpRecoveryCodeInput,
  useTwoFactorCopy,
} from "../components/TotpFlowParts";
import { formatMobileLoginError } from "../lib/login-error";
import {
  MOBILE_CLOUD_ORIGIN,
  resolveMobileOAuthRedirectUri,
  type MobileCloudOAuthProvider,
} from "../lib/mobile-cloud-oauth";
import { openMobileCloudAuthSessionAsync } from "../lib/mobile-oauth-browser";
import { formatMobileCopy, useMobileLocale } from "../lib/mobile-locale";
import { classifyMfaLoginError, isCompleteTotpCode, isPlausibleRecoveryCode } from "../lib/mobile-totp";
import { resolveMobileThemeStyles, useMobileTheme, type MobileResolvedTheme } from "../lib/mobile-theme";
import { readMobileLastInstanceUrl } from "../lib/preferences";
import { useSession } from "../lib/session";

const GITHUB_REPOSITORY_URL = "https://github.com/tianma-if/edgeever";
const DEFAULT_CLOUD_HOST = new URL(MOBILE_CLOUD_ORIGIN).hostname.toLowerCase();

const isCustomSelfHostedUrl = (raw: string | null | undefined): boolean => {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return false;
  try {
    return new URL(trimmed).hostname.toLowerCase() !== DEFAULT_CLOUD_HOST;
  } catch {
    return true;
  }
};

const EdgeEverBrandIcon = () => (
  <Svg width={40} height={40} viewBox="100 100 824 824">
    <Defs>
      <LinearGradient id="eeMobileTile" gradientUnits="userSpaceOnUse" x1="100" y1="100" x2="924" y2="924">
        <Stop offset="0%" stopColor="#36d98e" />
        <Stop offset="100%" stopColor="#12c578" />
      </LinearGradient>
    </Defs>
    <Rect x="100" y="100" width="824" height="824" rx="188" fill="url(#eeMobileTile)" />
    <G transform="translate(100 100) scale(0.74234234) translate(-72 -72)">
      <Path
        fill="#07130b"
        fillRule="evenodd"
        d="M253.5 707.5Q249 678 249.5 655Q250 632 253.5 611.5Q257 591 264.5 568.5Q272 546 281 530Q290 514 287 485Q284 456 283.5 417Q283 378 285 351.5Q287 325 292 299Q297 273 304.5 254.5Q312 236 318.5 227.5Q325 219 336 213Q347 207 358.5 207.5Q370 208 383 213.5Q396 219 407 226.5Q418 234 428 242.5Q438 251 455 268.5Q472 286 485.5 303.5Q499 321 510.5 339Q522 357 528 368.5Q534 380 534 385.5Q534 391 532.5 394.5Q531 398 527.5 401Q524 404 518 405Q512 406 507 404Q502 402 499.5 399.5Q497 397 491.5 386Q486 375 474 357Q462 339 450.5 324.5Q439 310 426 296.5Q413 283 400.5 272.5Q388 262 377 255.5Q366 249 361 248Q356 247 352.5 249.5Q349 252 344.5 261Q340 270 337 280Q334 290 329 325.5Q324 361 323.5 400Q323 439 327 479.5Q331 520 321 538Q311 556 306 568.5Q301 581 297 596Q293 611 291 624.5Q289 638 289 661Q289 684 292 702Q295 720 301 739.5Q307 759 315.5 776.5Q324 794 335 810Q346 826 358 838.5Q370 851 386.5 863.5Q403 876 419.5 884.5Q436 893 456 899.5Q476 906 501 909.5Q526 913 529.5 916Q533 919 534.5 922Q536 925 536 931.5Q536 938 532.5 943Q529 948 524 950Q519 952 505.5 951Q492 950 473 946Q454 942 426 931Q398 920 385.5 912.5Q373 905 359.5 894.5Q346 884 333.5 871.5Q321 859 313 849Q305 839 291 815Q277 791 267.5 764Q258 737 253.5 707.5ZM719 941.5Q716 936 717 929Q718 922 721 918.5Q724 915 727 913.5Q730 912 749 910Q768 908 785 903.5Q802 899 823 889.5Q844 880 860.5 868.5Q877 857 887.5 847Q898 837 911 820Q924 803 932 788.5Q940 774 947.5 753.5Q955 733 959.5 708Q964 683 964 660.5Q964 638 960.5 617.5Q957 597 952.5 582.5Q948 568 943.5 558Q939 548 931 535Q923 522 927 479Q931 436 930.5 400Q930 364 925.5 329Q921 294 917 280Q913 266 909 258.5Q905 251 902 249Q899 247 893 248.5Q887 250 867.5 264Q848 278 835.5 290.5Q823 303 810.5 318Q798 333 783.5 354Q769 375 762 387.5Q755 400 751 402.5Q747 405 742 405.5Q737 406 732 404Q727 402 723.5 397Q720 392 720.5 385Q721 378 736.5 353Q752 328 768 307.5Q784 287 803.5 267Q823 247 834 238Q845 229 858.5 221Q872 213 881 210Q890 207 899.5 207Q909 207 918.5 212Q928 217 935.5 226.5Q943 236 949.5 252Q956 268 960 286Q964 304 967.5 344.5Q971 385 970.5 418Q970 451 967 482.5Q964 514 972 528Q980 542 986 558Q992 574 996 591Q1000 608 1002 624.5Q1004 641 1003.5 667Q1003 693 998 719.5Q993 746 985 768Q977 790 964.5 812Q952 834 940 849Q928 864 915.5 876Q903 888 892.5 896Q882 904 858 917Q834 930 820 935Q806 940 789.5 944Q773 948 753 950Q733 952 727.5 949.5Q722 947 719 941.5ZM378.5 728Q373 718 373 714.5Q373 711 375.5 708Q378 705 387 699Q396 693 405 689Q414 685 426 682.5Q438 680 447.5 680Q457 680 467.5 682Q478 684 490 690Q502 696 512.5 706.5Q523 717 530.5 733Q538 749 539.5 762Q541 775 537 778Q533 781 515.5 784Q498 787 481 786.5Q464 786 451 783Q438 780 428.5 775.5Q419 771 412 766Q405 761 394.5 749.5Q384 738 378.5 728ZM713.5 778Q710 775 710.5 767Q711 759 714 749Q717 739 723.5 727.5Q730 716 740.5 706Q751 696 762 690.5Q773 685 785.5 682.5Q798 680 813 681Q828 682 843.5 688Q859 694 869.5 702.5Q880 711 880 714.5Q880 718 871.5 732Q863 746 853 755.5Q843 765 830.5 772Q818 779 804 782.5Q790 786 772.5 786.5Q755 787 736 784Q717 781 713.5 778ZM406 710Q395 716 398 722.5Q401 729 410 738.5Q419 748 427 753Q435 758 441 760Q447 762 444.5 749.5Q442 737 442.5 726.5Q443 716 445 707.5Q447 699 432 701.5Q417 704 406 710ZM819.5 701Q806 699 808 708.5Q810 718 810 730.5Q810 743 808 750.5Q806 758 806 760Q806 762 807 762Q808 762 815 759Q822 756 830.5 750Q839 744 846 736Q853 728 855.5 722Q858 716 845.5 709.5Q833 703 819.5 701ZM471 759.5Q469 763 469 765Q469 767 472 767.5Q475 768 488.5 768Q502 768 512 766Q522 764 519.5 754Q517 744 511 734Q505 724 498.5 718Q492 712 484.5 708Q477 704 475.5 704Q474 704 475 723Q476 742 474.5 749Q473 756 471 759.5ZM733 750.5Q730 759 730 761.5Q730 764 737 765.5Q744 767 763.5 767Q783 767 779.5 752Q776 737 776 730.5Q776 724 778 714Q780 704 770.5 708Q761 712 753 719.5Q745 727 740.5 734.5Q736 742 733 750.5ZM592.5 848.5Q588 841 588 836.5Q588 832 590 829Q592 826 599.5 822.5Q607 819 613.5 818Q620 817 626.5 817Q633 817 642.5 819Q652 821 655 822.5Q658 824 661.5 828.5Q665 833 664.5 838Q664 843 659.5 850Q655 857 645 867Q635 877 631.5 878.5Q628 880 625 879.5Q622 879 617.5 876Q613 873 605 864.5Q597 856 592.5 848.5Z"
      />
    </G>
  </Svg>
);

export const LoginScreen = () => {
  const { resolvedTheme } = useMobileTheme();
  const { resolvedLocale } = useMobileLocale();
  refreshLoginThemeStyles(resolvedTheme);
  const { t: twoFactor } = useTwoFactorCopy();
  const {
    clearCloudOAuthError,
    cloudOAuthError,
    cloudOAuthProgress,
    completeMfaSignIn,
    signIn,
    signInWithCloudOAuth,
  } = useSession();

  const [showSelfHostedForm, setShowSelfHostedForm] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const baseUrlEditedRef = useRef(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [oauthLabelWidth, setOauthLabelWidth] = useState<number>(0);
  const measuredWidthsRef = useRef<Partial<Record<MobileCloudOAuthProvider, number>>>({});

  // Second step after the password was accepted for an account with TOTP.
  const [mfa, setMfa] = useState<{ challenge: MfaChallenge; baseUrl: string; username: string; method: "totp" | "recovery" } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");

  useEffect(() => {
    measuredWidthsRef.current = {};
    setOauthLabelWidth(0);
  }, [resolvedLocale]);

  useEffect(() => {
    let active = true;
    void readMobileLastInstanceUrl().then((savedUrl) => {
      if (!active || !savedUrl || baseUrlEditedRef.current) return;
      if (isCustomSelfHostedUrl(savedUrl)) {
        setBaseUrl((current) => (current ? current : savedUrl));
        setShowSelfHostedForm(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const canSubmit = baseUrl.trim() && username.trim() && password;
  const canSubmitMfa = mfa
    ? mfa.method === "totp" ? isCompleteTotpCode(mfaCode) : isPlausibleRecoveryCode(recoveryCode)
    : false;

  const oauthBusyProvider = cloudOAuthProgress?.provider ?? null;
  const isCompletingOAuth = cloudOAuthProgress?.stage === "completing";
  const displayedOAuthError = error ?? cloudOAuthError;

  const handleCloudOAuth = async (provider: MobileCloudOAuthProvider) => {
    if (oauthBusyProvider || submitting) return;
    setError(null);
    await signInWithCloudOAuth({
      provider,
      locale: resolvedLocale,
      redirectUri: resolveMobileOAuthRedirectUri(Platform.OS),
      openAuthSessionAsync: (authUrl, redirectUrl) =>
        openMobileCloudAuthSessionAsync(authUrl, redirectUrl),
      onCompleting: () => {
        void import("./WorkspaceScreen");
      },
    });
  };

  const handleLabelLayout = (provider: MobileCloudOAuthProvider, width: number) => {
    const rounded = Math.ceil(width);
    if (measuredWidthsRef.current[provider] === rounded) return;
    measuredWidthsRef.current[provider] = rounded;
    const max = Math.max(
      measuredWidthsRef.current.google ?? 0,
      measuredWidthsRef.current.apple ?? 0,
      measuredWidthsRef.current.github ?? 0,
    );
    if (max > oauthLabelWidth) setOauthLabelWidth(max);
  };

  const handleSubmit = async () => {
    if (!canSubmit || submitting) {
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await signIn({ baseUrl, username, password, locale: resolvedLocale });
    } catch (signInError) {
      const challenge = getMfaChallenge(signInError);
      if (challenge) {
        setPassword("");
        setMfaCode("");
        setRecoveryCode("");
        setMfa({ challenge, baseUrl, username: username.trim(), method: "totp" });
      } else {
        setError(formatMobileLoginError(signInError, resolvedLocale));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const backToPassword = (message: string | null) => {
    setMfa(null);
    setMfaCode("");
    setRecoveryCode("");
    setError(message);
  };

  const switchMfaMethod = (method: "totp" | "recovery") => {
    setError(null);
    setMfaCode("");
    setRecoveryCode("");
    setMfa((current) => (current ? { ...current, method } : current));
  };

  const handleMfaSubmit = async () => {
    if (!mfa || !canSubmitMfa || submitting) {
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await completeMfaSignIn({
        baseUrl: mfa.baseUrl,
        challengeToken: mfa.challenge.challengeToken,
        ...(mfa.method === "recovery" ? { recoveryCode } : { code: mfaCode }),
        locale: resolvedLocale,
      });
    } catch (mfaError) {
      const outcome = classifyMfaLoginError(mfaError);
      if (outcome.kind === "expired") {
        backToPassword(twoFactor.loginExpired);
      } else if (outcome.kind === "retry") {
        if (mfa.method === "totp") setMfaCode("");
        setError(twoFactor[outcome.key]);
      } else {
        setError(formatMobileLoginError(mfaError, resolvedLocale));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const providerIconColor = resolvedTheme === "dark" ? "#eceff3" : "#2a3037";
  const githubRepoIconColor = resolvedTheme === "dark" ? "#94a3b8" : "#7b8490";
  const isOAuthView = !mfa && !showSelfHostedForm;

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.keyboard}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.form}>
            <View style={styles.header}>
              <EdgeEverBrandIcon />
              <View style={styles.headerText}>
                <Text style={styles.title}>EdgeEver</Text>
                <Text style={styles.subtitle}>
                  {showSelfHostedForm ? "连接你的自托管笔记空间" : "AI 原生开源笔记与个人知识库"}
                </Text>
              </View>
              <Pressable
                accessibilityLabel="GitHub 仓库"
                accessibilityRole="link"
                hitSlop={12}
                onPress={() => Linking.openURL(GITHUB_REPOSITORY_URL)}
                style={({ pressed }) => [
                  styles.githubButton,
                  pressed ? styles.githubButtonPressed : null,
                ]}
              >
                <GitHub color={githubRepoIconColor} size={17} />
              </Pressable>
            </View>
            {mfa ? (
              <>
                <View style={styles.field}>
                  <Text style={styles.stepTitle}>
                    {mfa.method === "totp" ? twoFactor.loginTitle : twoFactor.loginRecoveryTitle}
                  </Text>
                  <Text style={styles.stepDescription}>
                    {mfa.method === "totp"
                      ? formatMobileCopy(twoFactor.loginDescription, { username: mfa.username })
                      : twoFactor.loginRecoveryDescription}
                  </Text>
                </View>
                {mfa.method === "totp" ? (
                  <TotpCodeInput
                    inputStyle={styles.verificationInput}
                    autoFocus
                    label={twoFactor.loginCode}
                    onChangeText={setMfaCode}
                    onSubmit={() => void handleMfaSubmit()}
                    value={mfaCode}
                  />
                ) : (
                  <TotpRecoveryCodeInput
                    inputStyle={styles.verificationInput}
                    autoFocus
                    hint={twoFactor.recoveryCodeHint}
                    label={twoFactor.recoveryCode}
                    onChangeText={setRecoveryCode}
                    onSubmit={() => void handleMfaSubmit()}
                    value={recoveryCode}
                  />
                )}

                {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}

                <Pressable
                  accessibilityRole="button"
                  disabled={!canSubmitMfa || submitting}
                  onPress={() => void handleMfaSubmit()}
                  style={({ pressed }) => [
                    styles.button,
                    (!canSubmitMfa || submitting) && styles.buttonDisabled,
                    pressed && canSubmitMfa ? styles.buttonPressed : null,
                  ]}
                >
                  {submitting ? <ActivityIndicator color="#ffffff" /> : (
                    <Text style={styles.buttonText}>
                      {mfa.method === "totp" ? twoFactor.loginVerify : twoFactor.loginRecoverySubmit}
                    </Text>
                  )}
                </Pressable>
                <View style={styles.links}>
                  {mfa.method === "totp" ? (
                    <TotpLinkButton textStyle={styles.linkText} label={twoFactor.useRecoveryCode} onPress={() => switchMfaMethod("recovery")} />
                  ) : (
                    <TotpLinkButton textStyle={styles.linkText} label={twoFactor.useCode} onPress={() => switchMfaMethod("totp")} />
                  )}
                  <TotpLinkButton textStyle={styles.linkText} label={twoFactor.loginBackToPassword} onPress={() => backToPassword(null)} />
                </View>
              </>
            ) : isOAuthView ? (
              isCompletingOAuth && cloudOAuthProgress ? (
                <View
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.oauthCompletingCard,
                    resolvedTheme === "dark" ? styles.oauthCompletingCardDark : null,
                  ]}
                >
                  <View
                    style={[
                      styles.oauthCompletingSpinner,
                      resolvedTheme === "dark" ? styles.oauthCompletingSpinnerDark : null,
                    ]}
                  >
                    <ActivityIndicator color={providerIconColor} size="small" />
                  </View>
                  <Text
                    style={[
                      styles.oauthCompletingTitle,
                      resolvedTheme === "dark" ? styles.oauthCompletingTitleDark : null,
                    ]}
                  >
                    正在完成登录…
                  </Text>
                  <Text
                    style={[
                      styles.oauthCompletingDescription,
                      resolvedTheme === "dark" ? styles.oauthCompletingDescriptionDark : null,
                    ]}
                  >
                    {cloudOAuthProgress.provider === "google"
                      ? "已完成 Google 授权，正在连接你的笔记空间"
                      : cloudOAuthProgress.provider === "apple"
                        ? "已完成 Apple 授权，正在连接你的笔记空间"
                        : "已完成 GitHub 授权，正在连接你的笔记空间"}
                  </Text>
                </View>
              ) : (
                <View style={styles.oauthStack}>
                  {displayedOAuthError ? (
                    <Text accessibilityLiveRegion="polite" style={styles.error}>
                      {displayedOAuthError}
                    </Text>
                  ) : null}

                  {(
                    [
                      { id: "google" as const, label: "使用 Google 账号继续", icon: <GoogleLogoIcon /> },
                      { id: "apple" as const, label: "使用 Apple ID 继续", icon: <AppleLogoIcon color={providerIconColor} /> },
                      { id: "github" as const, label: "使用 GitHub 账号继续", icon: <GitHubLogoIcon color={providerIconColor} /> },
                    ]
                  ).map((item) => {
                    const busy = oauthBusyProvider === item.id;
                    return (
                      <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        disabled={Boolean(oauthBusyProvider)}
                        onPress={() => void handleCloudOAuth(item.id)}
                        style={({ pressed }) => [
                          styles.oauthButton,
                          pressed && !oauthBusyProvider ? styles.oauthButtonPressed : null,
                          Boolean(oauthBusyProvider) && !busy ? styles.oauthButtonMuted : null,
                        ]}
                      >
                        <View style={styles.oauthRow}>
                          <View style={styles.oauthIconWrap}>
                            {busy ? <ActivityIndicator color={providerIconColor} size="small" /> : item.icon}
                          </View>
                          <Text
                            numberOfLines={1}
                            onLayout={(event) => handleLabelLayout(item.id, event.nativeEvent.layout.width)}
                            style={[
                              styles.oauthLabel,
                              oauthLabelWidth > 0 ? { minWidth: oauthLabelWidth } : null,
                            ]}
                          >
                            {item.label}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}

                  <Text style={styles.sameEmailHint}>以上方式使用同一邮箱时，账号与数据自动互通</Text>

                  <View style={styles.dividerRow}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>或</Text>
                    <View style={styles.dividerLine} />
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    disabled={Boolean(oauthBusyProvider)}
                    onPress={() => {
                      setError(null);
                      clearCloudOAuthError();
                      setShowSelfHostedForm(true);
                    }}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      pressed ? styles.oauthButtonPressed : null,
                    ]}
                  >
                    <Server color="#525b66" size={16} />
                    <Text style={styles.secondaryButtonText}>连接自托管实例</Text>
                  </Pressable>
                </View>
              )
            ) : (
              <>
                <View style={styles.selfHostedTopBar}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setError(null);
                      setShowSelfHostedForm(false);
                    }}
                    style={styles.backButton}
                  >
                    <ChevronLeft color="#525b66" size={15} />
                    <Text style={styles.backButtonText}>返回快捷登录</Text>
                  </Pressable>
                  <Text style={styles.selfHostedBadge}>自托管实例</Text>
                </View>

                <View style={styles.field}>
                  <Text style={styles.label}>实例地址</Text>
                  <TextInput
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    onChangeText={(value) => {
                      baseUrlEditedRef.current = true;
                      setBaseUrl(value);
                    }}
                    placeholder={PUBLIC_DEMO_INSTANCE_URL}
                    placeholderTextColor="#94a3b8"
                    style={styles.input}
                    value={baseUrl}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.label}>用户名</Text>
                  <TextInput
                    autoCapitalize="none"
                    autoCorrect={false}
                    onChangeText={setUsername}
                    style={styles.input}
                    value={username}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.label}>密码</Text>
                  <TextInput
                    onChangeText={setPassword}
                    placeholder="首次登录密码"
                    placeholderTextColor="#94a3b8"
                    secureTextEntry
                    style={styles.input}
                    value={password}
                  />
                </View>

                {error ? <Text style={styles.error}>{error}</Text> : null}

                <Pressable
                  accessibilityRole="button"
                  disabled={!canSubmit || submitting}
                  onPress={handleSubmit}
                  style={({ pressed }) => [
                    styles.button,
                    (!canSubmit || submitting) && styles.buttonDisabled,
                    pressed && canSubmit ? styles.buttonPressed : null,
                  ]}
                >
                  {submitting ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonText}>登录</Text>}
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const baseLoginStyles = StyleSheet.create({
  safeArea: {
    backgroundColor: "#f7f8fa",
    flex: 1,
  },
  githubButton: {
    alignItems: "center",
    justifyContent: "center",
  },
  githubButtonPressed: {
    opacity: 0.6,
  },
  keyboard: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 24,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    marginBottom: 8,
  },
  headerText: {
    flex: 1,
  },
  title: {
    color: "#2a3037",
    fontSize: 20,
    fontWeight: "800",
    includeFontPadding: false,
    lineHeight: 24,
  },
  subtitle: {
    color: "#525b66",
    fontSize: 12,
    includeFontPadding: false,
    lineHeight: 16,
    marginTop: 2,
  },
  form: {
    alignSelf: "center",
    backgroundColor: "#ffffff",
    borderColor: "#e4e7ec",
    borderRadius: 18,
    borderWidth: 1,
    gap: 14,
    maxWidth: 404,
    padding: 24,
    width: "100%",
  },
  oauthStack: {
    gap: 10,
  },
  oauthCompletingCard: {
    alignItems: "center",
    backgroundColor: "#f7f8fa",
    borderColor: "#e4e7ec",
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  oauthCompletingCardDark: {
    backgroundColor: "#161d29",
    borderColor: "#263142",
  },
  oauthCompletingSpinner: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderColor: "#e4e7ec",
    borderRadius: 999,
    borderWidth: 1,
    height: 40,
    justifyContent: "center",
    marginBottom: 2,
    width: 40,
  },
  oauthCompletingSpinnerDark: {
    backgroundColor: "#0f172a",
    borderColor: "#334155",
  },
  oauthCompletingTitle: {
    color: "#2a3037",
    fontSize: 15,
    fontWeight: "700",
    includeFontPadding: false,
  },
  oauthCompletingTitleDark: {
    color: "#eceff3",
  },
  oauthCompletingDescription: {
    color: "#525b66",
    fontSize: 13,
    includeFontPadding: false,
    lineHeight: 19,
    textAlign: "center",
  },
  oauthCompletingDescriptionDark: {
    color: "#94a3b8",
  },
  oauthButton: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderColor: "#e4e7ec",
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: 14,
  },
  oauthButtonPressed: {
    backgroundColor: "#f3f5f8",
  },
  oauthButtonMuted: {
    opacity: 0.55,
  },
  oauthRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
  },
  oauthIconWrap: {
    alignItems: "center",
    height: 20,
    justifyContent: "center",
    width: 20,
  },
  oauthLabel: {
    color: "#2a3037",
    fontSize: 14,
    fontWeight: "600",
    includeFontPadding: false,
    textAlign: "left",
  },
  sameEmailHint: {
    color: "#7b8490",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
    textAlign: "center",
  },
  dividerRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    marginVertical: 8,
  },
  dividerLine: {
    backgroundColor: "#e4e7ec",
    flex: 1,
    height: 1,
  },
  dividerText: {
    color: "#7b8490",
    fontSize: 12,
  },
  secondaryButton: {
    alignItems: "center",
    backgroundColor: "#f3f5f8",
    borderColor: "#e4e7ec",
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 14,
  },
  secondaryButtonText: {
    color: "#525b66",
    fontSize: 13.5,
    fontWeight: "600",
    includeFontPadding: false,
  },
  selfHostedTopBar: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  backButton: {
    alignItems: "center",
    flexDirection: "row",
    gap: 4,
    paddingVertical: 2,
  },
  backButtonText: {
    color: "#525b66",
    fontSize: 12.5,
    fontWeight: "600",
  },
  selfHostedBadge: {
    color: "#7b8490",
    fontSize: 12,
    fontWeight: "500",
  },
  field: {
    gap: 6,
  },
  label: {
    color: "#525b66",
    fontSize: 13,
    fontWeight: "700",
  },
  input: {
    backgroundColor: "#f3f5f8",
    borderColor: "#e4e7ec",
    borderRadius: 10,
    borderWidth: 1,
    color: "#2a3037",
    fontSize: 15,
    minHeight: 46,
    paddingHorizontal: 14,
  },
  verificationInput: { borderColor: "#e4e7ec" },
  stepTitle: {
    color: "#2a3037",
    fontSize: 17,
    fontWeight: "800",
  },
  stepDescription: {
    color: "#525b66",
    fontSize: 13,
    lineHeight: 19,
  },
  linkText: { color: "#525b66" },
  links: {
    gap: 4,
  },
  error: {
    color: "#dc2626",
    fontSize: 13,
    lineHeight: 18,
  },
  button: {
    alignItems: "center",
    backgroundColor: "#2a3037",
    borderRadius: 12,
    justifyContent: "center",
    minHeight: 48,
  },
  buttonDisabled: {
    backgroundColor: "#94a3b8",
  },
  buttonPressed: {
    backgroundColor: "#363c44",
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
});

let styles = baseLoginStyles;
let loginStylesTheme: MobileResolvedTheme = "light";

const refreshLoginThemeStyles = (theme: MobileResolvedTheme) => {
  if (loginStylesTheme !== theme) {
    styles = resolveMobileThemeStyles(baseLoginStyles, theme);
    loginStylesTheme = theme;
  }
};
