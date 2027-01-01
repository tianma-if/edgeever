export type MobileWebViewPackageInfo = {
  packageName?: string | null;
  versionName?: string | null;
};

const ANDROID_WEBVIEW_PACKAGE_LABELS: Record<string, string> = {
  "com.google.android.webview": "Android System WebView",
  "com.google.android.webview.beta": "Android System WebView Beta",
  "com.google.android.webview.dev": "Android System WebView Dev",
  "com.google.android.webview.canary": "Android System WebView Canary",
  "com.android.webview": "AOSP WebView",
  "com.android.chrome": "Chrome",
  "com.google.android.apps.chrome": "Chrome",
  "com.chrome.beta": "Chrome Beta",
  "com.chrome.dev": "Chrome Dev",
  "com.chrome.canary": "Chrome Canary",
  "com.huawei.webview": "Huawei WebView",
};

/** Formats the active mobile WebView engine label for System Info and feedback diagnostics. */
export const formatMobileWebViewEngine = (
  info: MobileWebViewPackageInfo | null | undefined,
  options: {
    followSystemLabel: string;
    platform: string;
    unknownLabel: string;
  },
): string => {
  if (options.platform === "ios") {
    return `WKWebView (${options.followSystemLabel})`;
  }
  if (options.platform !== "android") {
    return options.unknownLabel;
  }

  const packageName = typeof info?.packageName === "string" ? info.packageName.trim() : "";
  const versionName = typeof info?.versionName === "string" ? info.versionName.trim() : "";
  if (!packageName && !versionName) {
    return options.unknownLabel;
  }

  const displayName = packageName
    ? (ANDROID_WEBVIEW_PACKAGE_LABELS[packageName.toLowerCase()] ?? packageName)
    : "WebView";

  return versionName ? `${displayName} ${versionName}` : displayName;
};
