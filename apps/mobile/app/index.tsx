import * as SplashScreen from "expo-splash-screen";
import { useIncomingShare } from "expo-sharing";
import { useIsRestoring } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Text } from "../src/components/LocalizedText";
import { LoginScreen } from "../src/screens/LoginScreen";
import { MfaRebindScreen } from "../src/screens/MfaRebindScreen";
import { clearAndRefreshIncomingShare } from "../src/lib/incoming-share-lifecycle";
import { useSession } from "../src/lib/session";
import { markStartup } from "../src/lib/startup-performance";
import { useMobileTheme } from "../src/lib/mobile-theme";

export const preloadWorkspaceScreen = () =>
  import("../src/screens/WorkspaceScreen");

const WorkspaceScreen = lazy(() =>
  preloadWorkspaceScreen().then((module) => ({ default: module.WorkspaceScreen }))
);

export default function IndexScreen() {
  const { isLoading, session } = useSession();
  const isRestoringCache = useIsRestoring();
  const {
    clearSharedPayloads,
    error: incomingShareError,
    isResolving: isResolvingIncomingShare,
    resolvedSharedPayloads,
    refreshSharePayloads,
    sharedPayloads,
  } = useIncomingShare();
  const incomingSharePayloads = resolvedSharedPayloads.length > 0
    ? resolvedSharedPayloads
    : sharedPayloads;
  const isWaitingForBinaryShareResolution = !incomingShareError
    && resolvedSharedPayloads.length === 0
    && sharedPayloads.some((payload) => payload.shareType !== "text" && payload.shareType !== "url");
  const handleIncomingShareHandled = useCallback(() => {
    void clearAndRefreshIncomingShare(clearSharedPayloads, refreshSharePayloads);
  }, [clearSharedPayloads, refreshSharePayloads]);

  useEffect(() => {
    if (!isLoading && !isRestoringCache) {
      markStartup("index-ready");
      void SplashScreen.hideAsync();
    }
  }, [isLoading, isRestoringCache]);

  if (isLoading || isRestoringCache) {
    return <StartupPlaceholder />;
  }

  // A recovery-code session may only rebind TOTP; business APIs answer 403.
  if (session?.mfaRebindRequired) {
    return <MfaRebindScreen />;
  }

  return session ? (
    <Suspense fallback={<StartupPlaceholder showBrand />}>
      <WorkspaceScreen
        key={JSON.stringify([session.baseUrl, session.user?.id])}
        incomingShareError={incomingShareError}
        incomingShareIsResolving={isResolvingIncomingShare || isWaitingForBinaryShareResolution}
        incomingSharePayloads={incomingSharePayloads}
        onIncomingShareHandled={handleIncomingShareHandled}
      />
    </Suspense>
  ) : (
    <LoginScreen />
  );
}

const StartupPlaceholder = ({ showBrand = false }: { showBrand?: boolean }) => {
  const { resolvedTheme } = useMobileTheme();
  const isDark = resolvedTheme === "dark";
  return (
    <View style={[styles.loading, isDark ? styles.loadingDark : null]}>
      {showBrand ? <Text style={[styles.brand, isDark ? styles.brandDark : null]}>EdgeEver</Text> : null}
      <ActivityIndicator color={isDark ? "#eceff3" : "#2a3037"} />
    </View>
  );
};

const styles = StyleSheet.create({
  loading: {
    alignItems: "center",
    backgroundColor: "#f7f8fa",
    flex: 1,
    gap: 16,
    justifyContent: "center",
  },
  loadingDark: {
    backgroundColor: "#0f172a",
  },
  brand: {
    color: "#2a3037",
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  brandDark: {
    color: "#eceff3",
  },
});
