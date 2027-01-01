import { describe, expect, test } from "bun:test";
import { formatMobileWebViewEngine } from "./mobile-webview-info";

describe("formatMobileWebViewEngine", () => {
  const options = {
    followSystemLabel: "跟随系统",
    platform: "android",
    unknownLabel: "未知",
  };

  test("formats standard Android System WebView and Chrome providers", () => {
    expect(formatMobileWebViewEngine({
      packageName: "com.google.android.webview",
      versionName: "131.0.6778.200",
    }, options)).toBe("Android System WebView 131.0.6778.200");

    expect(formatMobileWebViewEngine({
      packageName: "com.android.chrome",
      versionName: "128.0.6613.127",
    }, options)).toBe("Chrome 128.0.6613.127");

    expect(formatMobileWebViewEngine({
      packageName: "com.android.webview",
      versionName: "83.0.4103.106",
    }, options)).toBe("AOSP WebView 83.0.4103.106");

    expect(formatMobileWebViewEngine({
      packageName: "com.huawei.webview",
      versionName: "114.0.5735.196",
    }, options)).toBe("Huawei WebView 114.0.5735.196");
  });

  test("preserves custom vendor WebView package names verbatim", () => {
    expect(formatMobileWebViewEngine({
      packageName: "com.vendor.custom.webview",
      versionName: "99.0.1",
    }, options)).toBe("com.vendor.custom.webview 99.0.1");
  });

  test("handles partial or missing Android WebView package info safely", () => {
    expect(formatMobileWebViewEngine({ packageName: "com.google.android.webview", versionName: null }, options))
      .toBe("Android System WebView");
    expect(formatMobileWebViewEngine({ packageName: "", versionName: "120.0.0.0" }, options))
      .toBe("WebView 120.0.0.0");
    expect(formatMobileWebViewEngine(null, options)).toBe("未知");
    expect(formatMobileWebViewEngine({ packageName: "  ", versionName: "  " }, options)).toBe("未知");
  });

  test("formats iOS WKWebView with localized follow-system label", () => {
    expect(formatMobileWebViewEngine(null, {
      followSystemLabel: "Follow system",
      platform: "ios",
      unknownLabel: "Unknown",
    })).toBe("WKWebView (Follow system)");
  });
});
