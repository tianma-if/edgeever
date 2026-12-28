import { requireNativeModule } from "expo";

type EdgeEverKeyboardNativeModule = {
  show: () => boolean;
  setNavigationBarAppearance?: (isDark: boolean) => boolean;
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
