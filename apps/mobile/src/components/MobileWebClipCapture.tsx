import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { SAFE_DOM_WEBVIEW_PROPS } from "../lib/mobile-dom";
import type { MobileRenderedWebPage } from "../lib/mobile-web-clip";

type MobileWebClipCaptureProps = {
  onCaptured: (page: MobileRenderedWebPage) => void;
  onFailed: (message: string) => void;
  url: string;
};

type CaptureMessage =
  | {
      contentHtml: string;
      finalUrl: string;
      status: "captured";
      title: string;
      wechatPictures?: string[];
    }
  | {
      message: string;
      status: "failed";
    };

const CAPTURE_SCRIPT = `
  (function () {
    var attempts = 0;
    var completed = false;

    function post(payload) {
      if (completed) return;
      completed = true;
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }

    function text(selector) {
      var element = document.querySelector(selector);
      return element && element.textContent ? element.textContent.trim() : "";
    }

    function readTitle() {
      var titleMeta = document.querySelector('meta[property="og:title"], meta[name="twitter:title"]');
      return (titleMeta && titleMeta.getAttribute("content"))
        || text("#js_image_content .rich_media_title")
        || text("#activity-name")
        || text(".rich_media_title")
        || document.title
        || "";
    }

    function readWechatPictures() {
      var data = window.cgiDataNew;
      var list = data && Array.isArray(data.picture_page_info_list) ? data.picture_page_info_list : null;
      var pictures = [];
      if (list) {
        for (var i = 0; i < list.length; i += 1) {
          var item = list[i];
          if (item && typeof item.cdn_url === "string" && item.cdn_url.trim()) {
            pictures.push(item.cdn_url.trim());
          }
        }
      }
      if (pictures.length > 0 || attempts < 12) {
        return pictures;
      }
      var fallbackImgs = document.querySelectorAll("#js_article #img_list img");
      for (var j = 0; j < fallbackImgs.length; j += 1) {
        var img = fallbackImgs[j];
        var src = img.getAttribute("data-src") || img.getAttribute("data-original") || img.getAttribute("src") || "";
        if (src && src.indexOf("data:") !== 0) {
          pictures.push(src);
        }
      }
      return pictures;
    }

    function capture() {
      var pictureContent = document.querySelector("#js_content #js_image_content");
      if (pictureContent) {
        var pictures = readWechatPictures();
        if (pictures.length === 0 && attempts < 12) {
          attempts += 1;
          window.setTimeout(capture, 250);
          return;
        }
        var desc = pictureContent.querySelector("#js_image_desc");
        var descHtml = desc ? desc.innerHTML : "";
        var descText = desc && desc.textContent ? desc.textContent.trim() : "";
        if (pictures.length > 0 || descText) {
          post({
            status: "captured",
            title: readTitle(),
            contentHtml: descHtml,
            finalUrl: window.location.href,
            wechatPictures: pictures
          });
          return;
        }
      }

      var content = document.getElementById("js_content")
        || document.querySelector("article")
        || document.querySelector("main");
      var contentText = content && content.textContent ? content.textContent.trim() : "";

      if (content && contentText) {
        post({
          status: "captured",
          title: readTitle(),
          contentHtml: content.innerHTML,
          finalUrl: window.location.href
        });
        return;
      }

      var errorText = text(".weui-msg__title") || text(".weui-msg__desc");
      if (errorText) {
        post({ status: "failed", message: errorText });
        return;
      }

      attempts += 1;
      if (attempts >= 50) {
        post({ status: "failed", message: "页面加载完成，但没有找到可剪藏的正文。" });
        return;
      }
      window.setTimeout(capture, 250);
    }

    capture();
  })();
  true;
`;

export default function MobileWebClipCapture({
  onCaptured,
  onFailed,
  url,
}: MobileWebClipCaptureProps) {
  const completedRef = useRef(false);

  useEffect(() => {
    completedRef.current = false;
    const timeout = setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        onFailed("微信文章加载超时。");
      }
    }, 20_000);
    return () => clearTimeout(timeout);
  }, [onFailed, url]);

  const fail = (message: string) => {
    if (completedRef.current) return;
    completedRef.current = true;
    onFailed(message);
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    if (completedRef.current) return;
    try {
      const message = JSON.parse(event.nativeEvent.data) as CaptureMessage;
      if (message.status === "captured") {
        const wechatPictures = Array.isArray(message.wechatPictures)
          ? message.wechatPictures.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          : undefined;
        if (message.contentHtml.trim() || (wechatPictures && wechatPictures.length > 0)) {
          completedRef.current = true;
          onCaptured({
            contentHtml: message.contentHtml,
            finalUrl: message.finalUrl,
            title: message.title,
            ...(wechatPictures && wechatPictures.length > 0 ? { wechatPictures } : {}),
          });
          return;
        }
      }
      fail(message.status === "failed" ? message.message : "没有找到可剪藏的正文。");
    } catch {
      fail("无法解析微信文章正文。");
    }
  };

  return (
    <View pointerEvents="none" style={styles.host}>
      <WebView
        {...SAFE_DOM_WEBVIEW_PROPS}
        domStorageEnabled
        injectedJavaScript={CAPTURE_SCRIPT}
        javaScriptEnabled
        mixedContentMode="compatibility"
        onError={(event) => fail(event.nativeEvent.description || "微信文章加载失败。")}
        onHttpError={(event) => fail(`微信文章请求失败（HTTP ${event.nativeEvent.statusCode}）。`)}
        onMessage={handleMessage}
        originWhitelist={["https://*", "http://*"]}
        setSupportMultipleWindows={false}
        sharedCookiesEnabled
        source={{ uri: url }}
        style={styles.webView}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    height: 2,
    left: 0,
    opacity: 0.01,
    overflow: "hidden",
    position: "absolute",
    top: 0,
    width: 2,
  },
  webView: {
    height: 2,
    width: 2,
  },
});
