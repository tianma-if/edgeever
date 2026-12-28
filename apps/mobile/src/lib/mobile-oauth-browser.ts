import * as WebBrowser from "expo-web-browser";
import { AppState, Linking, Platform } from "react-native";
import { MOBILE_CLOUD_ORIGIN, runAndroidBrowserAuthSession } from "./mobile-cloud-oauth";

/**
 * Opens the cloud OAuth session.
 *
 * On Android, `expo-web-browser`'s `openAuthSessionAsync` only checks a single `startsWith(redirectUrl)`
 * prefix and immediately resolves `dismiss` on `AppState` resume. Using `runAndroidBrowserAuthSession`
 * accepts both the HTTPS App Link (`https://app.edgeever.app/_cloud/auth/native/app-callback`) and the
 * fallback custom-scheme deep link (`edgeever://auth/callback`) rendered by the handoff page when
 * App Links verification is unavailable, while avoiding the `AppState` vs `Linking` race on resume.
 */
export const openMobileCloudAuthSessionAsync = (
  authUrl: string,
  redirectUrl: string,
  cloudOrigin = MOBILE_CLOUD_ORIGIN,
): Promise<{ type: string; url?: string }> => {
  if (Platform.OS !== "android") {
    return WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
  }
  return runAndroidBrowserAuthSession({
    authUrl,
    cloudOrigin,
    openBrowserAsync: (url) => WebBrowser.openBrowserAsync(url),
    addUrlListener: (handler) => Linking.addEventListener("url", handler),
    addAppStateListener: (handler) => AppState.addEventListener("change", handler),
  });
};
