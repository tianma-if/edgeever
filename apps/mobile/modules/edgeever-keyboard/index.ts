import { requireNativeModule } from "expo";

export type AndroidWebViewPackageInfo = {
  packageName: string;
  versionName: string | null;
};

type EdgeEverKeyboardNativeModule = {
  show: () => boolean;
  setNavigationBarAppearance?: (isDark: boolean) => boolean;
  getWebViewPackageInfo?: () => { packageName?: string | null; versionName?: string | null } | null;
};

export const showEdgeEverKeyboard = () => {
  requireNativeModule<EdgeEverKeyboardNativeModule>("EdgeEverKeyboard").show();
};

export const setEdgeEverNavigationBarAppearance = (isDark: boolean) => {
  try {
    requireNativeModule<EdgeEverKeyboardNativeModule>("EdgeEverKeyboard").setNavigationBarAppearance?.(isDark);
  } catch {
    // Ignore when running on non-Android platforms or older native binaries.
  }
};

export const getEdgeEverAndroidWebViewPackageInfo = (): AndroidWebViewPackageInfo | null => {
  try {
    const info = requireNativeModule<EdgeEverKeyboardNativeModule>("EdgeEverKeyboard").getWebViewPackageInfo?.();
    if (!info) {
      return null;
    }
    const packageName = typeof info.packageName === "string" ? info.packageName.trim() : "";
    const versionName = typeof info.versionName === "string" && info.versionName.trim()
      ? info.versionName.trim()
      : null;
    if (!packageName && !versionName) {
      return null;
    }
    return { packageName, versionName };
  } catch {
    // Ignore when running on non-Android platforms or older native binaries.
    return null;
  }
};
