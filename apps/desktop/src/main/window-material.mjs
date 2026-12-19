export const WINDOW_MATERIALS = Object.freeze([
  "none",
  "glass",
  "mica",
  "sidebar",
  "hud",
]);

const WINDOW_MATERIAL_SET = new Set(WINDOW_MATERIALS);

export const MAC_VIBRANCY_BY_MATERIAL = Object.freeze({
  none: null,
  glass: "under-window",
  mica: "window",
  sidebar: "sidebar",
  hud: "hud",
});

export const WINDOWS_MATERIAL_BY_MATERIAL = Object.freeze({
  none: "none",
  glass: "acrylic",
  mica: "mica",
  sidebar: "tabbed",
  hud: "acrylic",
});

const OPAQUE_LIGHT_BACKGROUND = "#eef0f2";
const OPAQUE_DARK_BACKGROUND = "#121315";
const TRANSPARENT_BACKGROUND = "#00000000";
const WINDOWS_11_22H2_BUILD = 22621;

export const isWindowsBackgroundMaterialSupported = (osRelease) => {
  if (typeof osRelease !== "string") return false;
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(osRelease.trim());
  if (!match) return false;
  const major = Number(match[1]);
  const build = Number(match[3]);
  if (!Number.isFinite(major) || !Number.isFinite(build)) return false;
  return major > 10 || (major === 10 && build >= WINDOWS_11_22H2_BUILD);
};

export const getWindowMaterialCapabilities = ({ platform, osRelease }) => {
  if (platform === "darwin") {
    return {
      platform: "darwin",
      supportsMaterial: true,
      materials: [...WINDOW_MATERIALS],
    };
  }
  if (platform === "win32") {
    const supportsMaterial = isWindowsBackgroundMaterialSupported(osRelease);
    return {
      platform: "win32",
      supportsMaterial,
      materials: supportsMaterial ? [...WINDOW_MATERIALS] : ["none"],
    };
  }
  return {
    platform: "linux",
    supportsMaterial: false,
    materials: ["none"],
  };
};

export const normalizeWindowMaterialRequest = (input) => {
  if (input === null || input === undefined) {
    return { material: "none", transparentBackground: false, appearance: null };
  }
  if (typeof input !== "object" || Array.isArray(input)) return null;
  const material = typeof input.material === "string" ? input.material.trim() : "";
  if (!WINDOW_MATERIAL_SET.has(material)) return null;
  const appearance = input.appearance === "light" || input.appearance === "dark"
    ? input.appearance
    : null;
  if (material === "none") {
    return { material: "none", transparentBackground: false, appearance };
  }
  if (input.transparentBackground !== undefined && typeof input.transparentBackground !== "boolean") {
    return null;
  }
  return {
    material,
    transparentBackground: input.transparentBackground !== false,
    appearance,
  };
};

const opaqueBackgroundColor = (appearance, nativeTheme) => {
  if (appearance === "dark") return OPAQUE_DARK_BACKGROUND;
  if (appearance === "light") return OPAQUE_LIGHT_BACKGROUND;
  return nativeTheme?.shouldUseDarkColors ? OPAQUE_DARK_BACKGROUND : OPAQUE_LIGHT_BACKGROUND;
};

export const createWindowMaterialController = ({
  platform = process.platform,
  osRelease = "",
  nativeTheme = null,
  getMainWindow,
  writeDiagnostic,
}) => {
  let active = false;

  const capabilities = () => getWindowMaterialCapabilities({ platform, osRelease });

  const clearWindow = (targetWindow, appearance = null) => {
    if (nativeTheme) {
      try {
        nativeTheme.themeSource = "system";
      } catch {
        // Ignore platform errors while restoring theme source.
      }
    }
    if (!targetWindow || targetWindow.isDestroyed?.()) return;
    try {
      if (platform === "darwin") {
        targetWindow.setVibrancy?.(null);
      } else if (platform === "win32" && isWindowsBackgroundMaterialSupported(osRelease)) {
        targetWindow.setBackgroundMaterial?.("none");
      }
    } catch {
      // Best-effort clear; keep restoring opaque background below.
    }
    try {
      targetWindow.setBackgroundColor?.(opaqueBackgroundColor(appearance, nativeTheme));
    } catch {
      // Ignore best-effort background restoration errors.
    }
  };

  const reset = (targetWindow = getMainWindow?.(), appearance = null) => {
    if (!active) return false;
    active = false;
    clearWindow(targetWindow, appearance);
    return true;
  };

  const apply = (rawInput) => {
    const request = normalizeWindowMaterialRequest(rawInput);
    if (!request) {
      return { applied: false, material: "none", transparentBackground: false };
    }
    const targetWindow = getMainWindow?.();
    if (request.material === "none") {
      reset(targetWindow, request.appearance);
      return { applied: true, material: "none", transparentBackground: false };
    }
    const caps = capabilities();
    if (!caps.supportsMaterial || !targetWindow || targetWindow.isDestroyed?.()) {
      return { applied: false, material: "none", transparentBackground: false };
    }
    try {
      if (nativeTheme) {
        nativeTheme.themeSource = request.appearance ?? "system";
      }
      targetWindow.setBackgroundColor?.(
        request.transparentBackground
          ? TRANSPARENT_BACKGROUND
          : opaqueBackgroundColor(request.appearance, nativeTheme),
      );
      if (platform === "darwin") {
        targetWindow.setVibrancy?.(MAC_VIBRANCY_BY_MATERIAL[request.material]);
      } else if (platform === "win32") {
        targetWindow.setBackgroundMaterial?.(WINDOWS_MATERIAL_BY_MATERIAL[request.material]);
      }
      active = true;
      return {
        applied: true,
        material: request.material,
        transparentBackground: request.transparentBackground,
      };
    } catch (error) {
      void writeDiagnostic?.("window-material.apply-failed", {
        material: request.material,
        platform,
        message: error instanceof Error ? error.message : String(error),
      });
      active = false;
      clearWindow(targetWindow, request.appearance);
      return { applied: false, material: "none", transparentBackground: false };
    }
  };

  return {
    capabilities,
    apply,
    reset,
    isActive: () => active,
  };
};
