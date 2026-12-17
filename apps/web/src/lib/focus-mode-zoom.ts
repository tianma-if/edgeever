import { isAppleShortcutPlatform } from "@/lib/app-helpers";

export const DEFAULT_FOCUS_ZOOM = 1;
export const MIN_FOCUS_ZOOM = 0.5;
export const MAX_FOCUS_ZOOM = 2.5;
export const FOCUS_ZOOM_STEP = 0.1;
export const FOCUS_ZOOM_INDICATOR_DURATION_MS = 1400;

export const clampFocusZoom = (value: number): number => {
  if (!Number.isFinite(value)) return DEFAULT_FOCUS_ZOOM;
  const clamped = Math.min(MAX_FOCUS_ZOOM, Math.max(MIN_FOCUS_ZOOM, value));
  return Math.round(clamped * 100) / 100;
};

export const stepFocusZoom = (currentZoom: number, deltaY: number): number => {
  if (!Number.isFinite(deltaY) || deltaY === 0) return clampFocusZoom(currentZoom);
  const direction = deltaY < 0 ? 1 : -1;
  return clampFocusZoom(currentZoom + direction * FOCUS_ZOOM_STEP);
};

export const formatFocusZoomPercent = (zoom: number): string =>
  `${Math.round(clampFocusZoom(zoom) * 100)}%`;

export type FocusZoomWheelEventLike = {
  deltaY: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
};

export const isFocusZoomWheelGesture = (
  event: FocusZoomWheelEventLike,
  platform?: string,
): boolean => {
  if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return false;
  if (event.altKey) return false;
  return Boolean(event.ctrlKey) || (isAppleShortcutPlatform(platform) && Boolean(event.metaKey));
};

export type FocusZoomResetKeyEventLike = {
  key?: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
};

export const isFocusZoomResetShortcut = (
  event: FocusZoomResetKeyEventLike,
  platform?: string,
): boolean => {
  if (event.isComposing || event.keyCode === 229) return false;
  if (event.altKey || event.shiftKey) return false;
  if (!event.ctrlKey && !(isAppleShortcutPlatform(platform) && event.metaKey)) return false;
  return event.code === "Digit0" || event.code === "Numpad0" || event.key === "0";
};
