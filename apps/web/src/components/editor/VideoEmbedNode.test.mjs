import { afterEach, describe, expect, test } from "bun:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { I18nextProvider, initReactI18next } from "react-i18next";
import i18next from "i18next";
import { Editor } from "@tiptap/core";
import { enUS } from "@edgeever/shared/i18n";
import { createEdgeEverDocumentExtensions, VIDEO_EMBED_NODE_TYPE } from "@edgeever/shared";
import { createEdgeEverMarkdownMathematics } from "../../../../../packages/shared/src/mathematics-markdown.ts";
import { ensureTestWindowDom, restoreTestGlobal } from "../../lib/restore-test-global.mjs";
import { VideoEmbedCard, createVideoEmbedExtension } from "./VideoEmbedNode.tsx";

const createTestI18n = async () => {
  const instance = i18next.createInstance();
  await instance.use(initReactI18next).init({
    lng: "en-US",
    resources: { "en-US": { translation: enUS } },
    interpolation: { escapeValue: false },
  });
  return instance;
};

describe("VideoEmbedNode", () => {
  const globals = ["window", "document", "requestAnimationFrame", "cancelAnimationFrame", "IS_REACT_ACT_ENVIRONMENT"];
  const originals = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  let root;

  afterEach(async () => {
    if (root) await act(async () => root.unmount());
    root = undefined;
    for (const [key, descriptor] of originals) {
      if (key === "window") {
        restoreTestGlobal(key, descriptor?.value);
      } else if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete globalThis[key];
      }
    }
  });

  test("renders sandboxed iframe for YouTube/Bilibili and native video for direct URLs", async () => {
    const i18n = await createTestI18n();
    const fakeEditor = { isEditable: true };

    const ytHtml = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(VideoEmbedCard, {
          editor: fakeEditor,
          node: {
            attrs: {
              url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
              provider: "youtube",
              embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
            },
            nodeSize: 1,
          },
          getPos: () => 0,
          updateAttributes: () => {},
        }),
      ),
    );
    expect(ytHtml).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(ytHtml).toContain('sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"');
    expect(ytHtml).toContain('target="_blank"');
    expect(ytHtml).toContain("Revert to plain link");

    const mp4Html = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(VideoEmbedCard, {
          editor: fakeEditor,
          node: {
            attrs: {
              url: "https://cdn.example.com/clip.mp4",
              provider: "direct",
              embedUrl: "https://cdn.example.com/clip.mp4",
            },
            nodeSize: 1,
          },
          getPos: () => 0,
          updateAttributes: () => {},
        }),
      ),
    );
    expect(mp4Html).toContain("<video");
    expect(mp4Html).toContain("https://cdn.example.com/clip.mp4");
  });

  test("resolves b23.tv short links and supports reverting to a plain link", async () => {
    ensureTestWindowDom();
    const { window } = parseHTML("<!DOCTYPE html><html><head></head><body><div id='root'></div></body></html>");
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
    globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    const i18n = await createTestI18n();
    const editor = new Editor({
      extensions: [
        ...createEdgeEverDocumentExtensions({
          mathematics: createEdgeEverMarkdownMathematics(),
          videoEmbed: createVideoEmbedExtension(),
        }),
      ],
      content: {
        type: "doc",
        content: [{
          type: VIDEO_EMBED_NODE_TYPE,
          attrs: { url: "https://b23.tv/abc1234" },
        }],
      },
    });

    const updates = [];
    const container = window.document.getElementById("root");
    root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(VideoEmbedCard, {
            editor,
            node: editor.state.doc.firstChild,
            getPos: () => 0,
            updateAttributes: (patch) => {
              updates.push(patch);
              editor.commands.command(({ tr }) => {
                tr.setNodeMarkup(0, undefined, { ...editor.state.doc.firstChild.attrs, ...patch });
                return true;
              });
            },
            resolveShortUrl: async () => ({
              resolvedUrl: "https://www.bilibili.com/video/BV1xx411c7xx",
            }),
          }),
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(updates[0]).toEqual({
      resolvedUrl: "https://www.bilibili.com/video/BV1xx411c7xx",
      provider: "bilibili",
      embedUrl: "https://player.bilibili.com/player.html?bvid=BV1xx411c7xx&autoplay=0",
    });

    const revertButton = container.querySelector('button[aria-label="Revert to plain link"]');
    expect(revertButton).not.toBeNull();
    await act(async () => {
      revertButton.dispatchEvent(new window.Event("click", { bubbles: true }));
    });

    expect(editor.getJSON().content[0]).toEqual({
      type: "paragraph",
      content: [{
        type: "text",
        text: "https://www.bilibili.com/video/BV1xx411c7xx",
        marks: [{
          type: "link",
          attrs: {
            href: "https://www.bilibili.com/video/BV1xx411c7xx",
            target: "_blank",
            rel: "noopener noreferrer nofollow",
            class: null,
            title: null,
          },
        }],
      }],
    });
    editor.destroy();
  });
});
