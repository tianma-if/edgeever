import type { Editor } from "@tiptap/react";
import {
  CALLOUT_OPEN,
  DEFAULT_NOTE_PROSE_FONT_SIZE,
  DEFAULT_NOTE_PROSE_LINE_HEIGHT,
  flattenDetailsForLinearHtml,
  NOTE_PROSE_HEADING_SCALE,
  noteProseCodeFontSize,
  noteProseStyleCssVariables,
  parseNoteProseParagraphSpacing,
  parseNoteProseTextAlign,
  parseNoteProseLetterSpacing,
  parseNoteProseEmphasisStyle,
  parseNoteProseHeadingStyle,
  parseNoteProseLineHeight,
  parseNoteProseQuoteStyle,
  type NoteProsePaletteColors,
  detectPublishImageMimeType,
  isPublishImageMimeType,
} from "@edgeever/shared";
import katex from "katex";
import "katex/contrib/mhchem";
import { toCanvas } from "html-to-image";
import { marked } from "marked";
import { safeMarkdownPreview } from "./safe-markdown-preview";
import { MERMAID_THEME_PALETTES } from "@/components/ThemeProvider";
import { renderThemedMermaidSvg } from "@/lib/mermaid-renderer";
import { normalizeMermaidSvgForViewer } from "@/lib/mermaid-svg";
import { copyHtmlToClipboard } from "@/lib/clipboard";
import { parseCustomCssToStyles } from "@/lib/css-sandbox";
import { readNoteCoverTags } from "@/lib/note-cover-tags";
import { readNoteProseStylePreference } from "@/lib/note-prose-style-preference";
import { createConfiguredPublishImageUploader, PublishImageError } from "@/lib/publish-image-host";
import { api, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { toApiResourceUrl } from "@/lib/desktop-resources";
import {
  applyWeChatProseChrome,
  type PublishProseStyle,
  type WeChatMetrics,
} from "@/lib/wechat-copy-chrome";
import {
  collectTextNodes,
  convertImageGalleriesForWeChat,
  convertTaskLists,
  embedMarkdownMath,
  highlightCodeForWeChat,
  neutralizeWeChatTopics,
  splitMathText,
} from "@/lib/wechat-copy-transforms";

const PUBLISH_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif";
const PUBLISH_MONO = "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
const BODY_COLOR = "#27272a";
const QUOTE_COLOR = "#3d4450";
const LINK_COLOR = "#404040";

const HEADING_LAYOUT = {
  h1: { margin: "0 0 14px", lineHeight: 1.26, weight: 650, tracking: "-0.02em", color: "#1a1d21" },
  h2: { margin: "24px 0 10px", lineHeight: 1.3, weight: 600, tracking: "-0.015em", color: "#27272a" },
  h3: { margin: "20px 0 9px", lineHeight: 1.35, weight: 600, tracking: "-0.01em", color: "#27272a" },
  h4: { margin: "18px 0 7px", lineHeight: 1.38, weight: 600, tracking: "-0.006em", color: "#1e293b" },
  h5: { margin: "16px 0 6px", lineHeight: 1.4, weight: 600, tracking: "-0.005em", color: "#334155" },
  h6: { margin: "14px 0 6px", lineHeight: 1.42, weight: 600, tracking: "-0.005em", color: "#334155" },
} as const;

const headingStyle = (tag: keyof typeof HEADING_LAYOUT, metrics: WeChatMetrics) => {
  const layout = HEADING_LAYOUT[tag];
  const size = Math.round(metrics.fontSize * NOTE_PROSE_HEADING_SCALE[tag]);
  return `margin: ${layout.margin}; padding: 0; font-family: ${PUBLISH_FONT}; font-size: ${size}px; line-height: ${layout.lineHeight}; font-weight: ${layout.weight}; letter-spacing: ${layout.tracking}; color: ${layout.color};`;
};

const listMarker = (list: HTMLElement, tag: "ul" | "ol") => {
  const parent = list.parentElement?.closest("ul, ol");
  if (!parent) return tag === "ul" ? "disc" : "decimal";
  if (parent.parentElement?.closest("ul, ol")) return tag === "ul" ? "square" : "lower-roman";
  return tag === "ul" ? "circle" : "lower-alpha";
};

const applyLegacyWeChatStyles = (
  root: HTMLElement,
  metrics: WeChatMetrics,
  colors: NoteProsePaletteColors | null,
  _accentOnly: boolean,
  proseStyle: PublishProseStyle,
) => {
  const rhythm = noteProseStyleCssVariables(proseStyle);
  const fontSize = `${metrics.fontSize}px`;
  const lineHeight = String(metrics.lineHeight);
  const codeSize = `${noteProseCodeFontSize(metrics.fontSize)}px`;
  // A named hue recolors links and bold, matching the editor. Inline code stays neutral cool gray.
  const link = colors?.link ?? LINK_COLOR;
  const inlineCodeColor = "#1f2937";
  const inlineCodeBackground = "#f3f4f6";
  const accent = colors?.accent ?? "#374151";
  const surface = colors?.surface ?? "#f3f4f6";
  const divider = colors?.divider ?? "#d1d5db";
  const bold = colors ? `font-weight: 800; color: ${accent};` : "font-weight: 800;";
  const thBackground = colors ? colors.accent : "#f3f4f6";
  const thColor = colors ? "#ffffff" : "#111827";
  const textStyle = `font-family: ${PUBLISH_FONT}; font-size: ${fontSize}; line-height: ${lineHeight}; letter-spacing: ${rhythm["--editor-body-letter-spacing"]}; color: ${BODY_COLOR};`;
  const h2Base = headingStyle("h2", metrics);
  const h3Base = headingStyle("h3", metrics);
  const h2Style = proseStyle.headingStyle === "bar"
    ? `${h2Base.replace(/padding:\s*0;/, "padding: 0 0 0 10px;")} border-left: 4px solid ${accent};`
    : proseStyle.headingStyle === "numbered"
      ? "margin: 36px 0 24px; padding: 0; font-size: 0; line-height: 1.35;"
      : h2Base;
  const h3Style = proseStyle.headingStyle === "bar"
    ? `${h3Base.replace(/padding:\s*0;/, "padding: 0 0 0 8px;")} border-left: 3px solid ${accent};`
    : proseStyle.headingStyle === "numbered"
      ? `margin: 1.6em 0 0.6em; padding: 0; font-family: ${PUBLISH_FONT}; font-size: ${Math.round(metrics.fontSize * NOTE_PROSE_HEADING_SCALE.h3)}px; font-weight: 700; line-height: 1.4; letter-spacing: -0.01em; color: #111827; text-align: left;`
      : h3Base;
  const h4Style = proseStyle.headingStyle === "numbered"
    ? `display: inline-block; margin: 16px 0 8px; padding: 1px 6px; border-radius: 3px; background: #fde68a; color: #111827; font-family: ${PUBLISH_FONT}; font-size: ${Math.round(metrics.fontSize * NOTE_PROSE_HEADING_SCALE.h4)}px; font-weight: 800; line-height: 1.5;`
    : headingStyle("h4", metrics);
  const blockquoteStyle = proseStyle.quoteStyle === "dashed"
    ? `margin: 0 0 20px; padding: 12px 16px; border: 1px dashed #d1d5db; border-radius: 8px; background: #f9fafb; color: ${QUOTE_COLOR}; font-family: ${PUBLISH_FONT}; line-height: ${lineHeight};`
    : proseStyle.quoteStyle === "accent-bar"
      ? `margin: 0 0 16px; padding: 12px 16px; border: 0; border-left: 3px solid ${accent}; border-radius: 0 6px 6px 0; background: ${surface}; color: ${QUOTE_COLOR}; font-family: ${PUBLISH_FONT}; line-height: ${lineHeight};`
      : proseStyle.quoteStyle === "minimal-rule"
        ? `margin: 0 0 16px; padding: 12px 4px; border: 0; border-top: 1px solid #e5e7eb; border-bottom: 1px solid #e5e7eb; border-radius: 0; background: transparent; color: ${QUOTE_COLOR}; font-family: ${PUBLISH_FONT}; line-height: ${lineHeight};`
        : `margin: 0 0 16px; padding: 12px 16px; border: 0; border-radius: 8px; background: #f3f5f7; color: ${QUOTE_COLOR}; font-family: ${PUBLISH_FONT}; line-height: ${lineHeight};`;
  const preStyle = proseStyle.quoteStyle === "dashed"
    ? `margin: 0 0 20px; padding: 14px 18px; overflow: hidden; border: 0; border-left: 3px solid ${accent}; border-radius: 0 8px 8px 0; background: #f9fafb; color: #0f172a; font-family: ${PUBLISH_MONO}; font-size: ${codeSize}; line-height: 1.75; text-align: left; white-space: pre-wrap;`
    : `margin: 0 0 16px; padding: 14px 16px; overflow: hidden; border: 1px solid #e4e4e4; border-radius: 8px; background: #fafafa; color: #0f172a; font-family: ${PUBLISH_MONO}; font-size: ${codeSize}; line-height: 1.6; text-align: left; white-space: pre-wrap;`;
  // Match the editor header size and keep paragraph defaults out of table cells.
  const tableHeaderSize = fontSize;
  const accentGradient = `background-color: ${accent}; background-image: linear-gradient(135deg, rgba(255,255,255,0), rgba(255,255,255,0.2));`;
  const thStyle = `padding: 8px 13px; border: 1px solid #e5e5e5; background: ${thBackground}; color: ${thColor}; font-weight: 700; font-size: ${tableHeaderSize}; text-align: left; vertical-align: top;`;
  const imgStyle =
    "display: block; max-width: 100%; height: auto; margin: 16px 0; padding: 6px; box-sizing: border-box; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; box-shadow: 0 4px 12px -2px rgba(0,0,0,0.08);";
  const paragraphBottom = rhythm["--editor-paragraph-spacing"];
  const styles: Record<string, string> = {
    p: `margin: 0 0 ${paragraphBottom}; padding: 0; text-align: ${rhythm["--editor-body-text-align"]}; ${textStyle}`,
    h1: headingStyle("h1", metrics),
    h2: h2Style,
    h3: h3Style,
    h4: h4Style,
    h5: headingStyle("h5", metrics),
    h6: headingStyle("h6", metrics),
    blockquote: blockquoteStyle,
    li: `margin: 4px 0; line-height: ${lineHeight}; ${textStyle}`,
    a: `color: ${link}; font-weight: 500; text-decoration: underline; text-underline-offset: 2px;`,
    strong: bold,
    b: bold,
    em: "font-style: italic;",
    del: "text-decoration: line-through;",
    ...(proseStyle.emphasisStyle === "marker"
      ? {
          u: `text-decoration: none; border-bottom: 2px solid ${divider}; padding-bottom: 1px; color: ${BODY_COLOR}; font-weight: 600;`,
          mark: "background-color: #fde68a; color: #111827; padding: 1px 4px; border-radius: 2px; font-weight: 600;",
        }
      : {}),
    code: `padding: 2px 6px; border: 0; border-radius: 4px; background: ${inlineCodeBackground}; color: ${inlineCodeColor}; font-family: ${PUBLISH_MONO}; font-size: ${codeSize}; font-weight: 600;`,
    pre: preStyle,
    hr: proseStyle.headingStyle === "numbered"
      ? "margin: 28px 0; border: 0; border-top: 1px solid #e5e7eb;"
      : "margin: 24px 0; border: 0; border-top: 1px solid #1a1d21;",
    table: `width: 100%; margin: 20px 0; border-collapse: collapse; font-size: ${fontSize}; line-height: 1.45;`,
    th: thStyle,
    td: `padding: 8px 13px; border: 1px solid #e5e5e5; color: ${BODY_COLOR}; text-align: left; vertical-align: top;`,
    img: imgStyle,
  };

  root.style.cssText = `${textStyle} background-color: #ffffff; word-break: break-word;`;
  root.querySelectorAll("[data-edgeever-video-note]").forEach((element) => element.remove());

  root.querySelectorAll<HTMLElement>("*").forEach((element) => {
    if (element.closest("[data-ee-math]")) return;
    const tagName = element.tagName.toLowerCase();
    if (tagName === "ul" || tagName === "ol") {
      element.style.cssText = `margin: 0 0 16px; padding-left: 24px; line-height: ${lineHeight}; list-style-type: ${listMarker(element, tagName)};${element.style.cssText}`;
      return;
    }
    const isMergeDivider =
      tagName === "hr" && element.matches("[data-edgeever-merge-divider], .edgeever-merge-divider");
    const quoted = (tagName === "p" || tagName === "li") && element.closest("blockquote");
    const cell = tagName === "p" ? element.closest("th, td") : null;
    const baseStyle = cell
      ? `margin: 0; padding: 0; font-family: ${PUBLISH_FONT}; font-size: ${cell.tagName.toLowerCase() === "th" ? tableHeaderSize : fontSize}; line-height: 1.45; text-align: inherit; letter-spacing: inherit; color: ${cell.tagName.toLowerCase() === "th" ? thColor : BODY_COLOR};`
      : styles[tagName] || "";
    // One color declaration. A second `color` later in the attribute is easy for WeChat to drop.
    const style = isMergeDivider
      ? "margin: 24px 0; border: 0; border-top: 2px solid #1a1d21;"
      : quoted
        ? baseStyle.replace(/(^|;)\s*color:\s*[^;]+/i, `$1 color: ${QUOTE_COLOR}`)
        : baseStyle;
    if (style) element.style.cssText = `${style}${element.style.cssText}`;
  });

  if (proseStyle.emphasisStyle === "marker") {
    root.querySelectorAll<HTMLElement>("p > strong, p > b, li > strong, li > b").forEach((element) => {
      if (element.closest("td, th, h1, h2, h3, h4, h5, h6")) return;
      element.style.cssText = `${element.style.cssText}; border-bottom: 2px solid ${divider}; padding-bottom: 1px;`;
    });
    root.querySelectorAll<HTMLElement>("blockquote strong, blockquote b").forEach((element) => {
      element.style.cssText = `${element.style.cssText}; color: ${accent}; font-weight: 700; border-bottom: 3px solid #fde68a; padding-bottom: 2px;`;
    });
  }

  applyWeChatProseChrome(root, { metrics, colors, proseStyle, accent, divider, accentGradient });

  root.querySelectorAll<HTMLElement>("pre code").forEach((element) => {
    element.style.cssText = `padding: 0; border: 0; background: transparent; color: inherit; font-family: ${PUBLISH_MONO}; font-size: ${codeSize}; font-weight: 400; white-space: pre-wrap;`;
  });

  root.querySelectorAll<HTMLElement>("table").forEach((table) => {
    table.querySelectorAll<HTMLElement>("tbody tr").forEach((tr, index) => {
      if (index % 2 === 1) {
        tr.querySelectorAll<HTMLElement>("td").forEach((td) => {
          td.style.backgroundColor = "#f9fafb";
        });
      }
    });
    table.querySelectorAll<HTMLElement>("th strong, th b").forEach((el) => {
      el.style.color = thColor;
    });
    table.querySelectorAll<HTMLElement>("td strong, td b").forEach((el) => {
      el.style.color = "#111827";
    });
  });
};

const applyInlineStyles = (
  root: HTMLElement,
  metrics: WeChatMetrics,
  colors: NoteProsePaletteColors | null,
  customCss: string,
  accentOnly: boolean,
  proseStyle: PublishProseStyle,
) => {
  applyLegacyWeChatStyles(root, metrics, colors, accentOnly, proseStyle);

  const customStyles = customCss ? parseCustomCssToStyles(customCss) : null;
  if (!customStyles) return;

  root.querySelectorAll<HTMLElement>("*").forEach((element) => {
    if (element.getAttribute("data-ee-publish-chrome") === "true") return;
    if (element.closest("[data-ee-math]")) return;
    const extra = customStyles[element.tagName.toLowerCase()];
    if (extra) element.style.cssText = `${element.style.cssText}; ${extra}`;
  });
};

const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === "string") {
      resolve(reader.result);
      return;
    }
    reject(new Error("Could not encode image for clipboard"));
  };
  reader.onerror = () => reject(reader.error ?? new Error("Could not read image for clipboard"));
  reader.readAsDataURL(blob);
});

const canvasToPng = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((png) => {
    if (png) {
      resolve(png);
      return;
    }
    reject(new Error("Could not convert image to PNG"));
  }, "image/png");
});

const rasterizeImageElement = async (image: HTMLImageElement, scale = 1) => {
  if (!image.complete || image.naturalWidth === 0) {
    await image.decode();
  }
  if (image.naturalWidth === 0 || image.naturalHeight === 0) {
    throw new Error("Could not decode image for clipboard");
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(image.naturalWidth * scale);
  canvas.height = Math.ceil(image.naturalHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not create image canvas");
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvasToPng(canvas);
};

const rasterizeBlob = async (blob: Blob) => {
  if (blob.type.toLocaleLowerCase() === "image/svg+xml") {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      return rasterizeImageElement(image);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Could not create image canvas");
    }
    context.drawImage(bitmap, 0, 0);
    return canvasToPng(canvas);
  } finally {
    bitmap.close();
  }
};

const preparePublishImage = async (blob: Blob) => {
  // Preserve raster containers byte-for-byte, including every animation frame.
  // Sniff headers too: resource endpoints may return a generic content type.
  const mime = detectPublishImageMimeType(new Uint8Array(await blob.slice(0, 256).arrayBuffer()));
  if (mime) return blob.type === mime ? blob : new Blob([blob], { type: mime });
  if (isPublishImageMimeType(blob.type.toLowerCase())) throw new Error("Image bytes do not match their format");
  return rasterizeBlob(blob);
};

const getSvgSize = (svg: string) => {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = parsed.documentElement;
  const viewBox = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const width = Number.parseFloat(root.getAttribute("width") || "");
  const height = Number.parseFloat(root.getAttribute("height") || "");
  const viewBoxWidth = viewBox && viewBox.length === 4 ? viewBox[2] : Number.NaN;
  const viewBoxHeight = viewBox && viewBox.length === 4 ? viewBox[3] : Number.NaN;
  return {
    width: Number.isFinite(viewBoxWidth) ? viewBoxWidth : Number.isFinite(width) ? width : 800,
    height: Number.isFinite(viewBoxHeight) ? viewBoxHeight : Number.isFinite(height) ? height : 600,
  };
};

const WECHAT_MERMAID_MAX_EDGE = 1280;

const canvasToJpeg = (canvas: HTMLCanvasElement, quality = 0.86) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (jpeg) => {
        if (jpeg) {
          resolve(jpeg);
          return;
        }
        reject(new Error("Could not convert image to JPEG"));
      },
      "image/jpeg",
      quality,
    );
  });

const svgToTransparentPng = async (svg: string) => {
  const objectUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, image.naturalWidth);
    canvas.height = Math.max(1, image.naturalHeight);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create ornament canvas");
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((png) => {
        if (png) {
          resolve(png);
          return;
        }
        reject(new Error("Could not convert ornament to PNG"));
      }, "image/png");
    });
    return blobToDataUrl(blob);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

const rasterizePublishOrnamentsForWeChat = async (root: HTMLElement) => {
  const images = Array.from(root.querySelectorAll<HTMLImageElement>("img[data-ee-publish-ornament]"));
  await Promise.all(images.map(async (image) => {
    const source = image.getAttribute("src")?.trim() ?? "";
    if (!source.startsWith("data:image/svg+xml")) return;
    try {
      const encoded = source.replace(/^data:image\/svg\+xml(?:;charset=utf-8)?,/, "");
      const svg = decodeURIComponent(encoded);
      image.setAttribute("src", await svgToTransparentPng(svg));
    } catch {
      // Keep the SVG data URI in the live preview; WeChat copy can drop a broken ornament.
    }
  }));
};

const svgToWeChatImage = async (svg: string) => {
  const markup = normalizeMermaidSvgForViewer(svg);
  const size = getSvgSize(markup);
  const image = new Image();
  // A Blob URL can taint the canvas when Mermaid uses HTML labels.
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await image.decode();
  const naturalWidth = image.naturalWidth || size.width;
  const naturalHeight = image.naturalHeight || size.height;
  const scale = Math.min(2, WECHAT_MERMAID_MAX_EDGE / Math.max(naturalWidth, naturalHeight, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not create image canvas");
  }
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const displayWidth = Math.min(size.width || naturalWidth, 677);
  const displayHeight = displayWidth * (naturalHeight / Math.max(naturalWidth, 1));
  return {
    blob: await canvasToJpeg(canvas),
    width: displayWidth,
    height: displayHeight,
  };
};

const renderMermaidSvg = (source: string) => renderThemedMermaidSvg(source, {
  palette: MERMAID_THEME_PALETTES["zinc-light"],
  font: "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
  padding: 24,
});

const embedMermaidForWeChat = async (
  root: HTMLElement,
  editor?: Editor,
  uploadImage = createConfiguredPublishImageUploader(),
) => {
  const codeBlocks = Array.from(root.querySelectorAll<HTMLElement>("pre > code.language-mermaid"));
  if (codeBlocks.length === 0) {
    return;
  }

  const renderedBlocks = editor
    ? Array.from(editor.view.dom.querySelectorAll<HTMLElement>(".edgeever-mermaid-code-block"))
    : [];
  for (const [index, codeBlock] of codeBlocks.entries()) {
    const source = codeBlock.textContent?.trim();
    const pre = codeBlock.closest("pre");
    if (!source || !pre) {
      continue;
    }

    try {
      let svg = "";
      try {
        svg = await renderMermaidSvg(source);
      } catch {
        svg = renderedBlocks[index]?.querySelector("svg")?.outerHTML || "";
      }
      if (!svg) throw new PublishImageError("render");

      const { blob, width, height } = await svgToWeChatImage(svg);
      const paragraph = document.createElement("p");
      paragraph.style.cssText = "text-align: center; margin: 1em 0;";
      const image = document.createElement("img");
      image.src = await uploadImage(blob);
      image.setAttribute("data-ee-published-image", "true");
      image.width = Math.round(width);
      image.height = Math.round(height);
      image.alt = "Mermaid diagram";
      image.style.cssText = "display: inline-block; max-width: 100%; height: auto;";
      paragraph.appendChild(image);
      pre.replaceWith(paragraph);
    } catch (error) {
      if (error instanceof PublishImageError) throw error;
      throw new PublishImageError("render", { cause: error });
    }
  }
};

const isContentImage = (image: HTMLImageElement) =>
  Boolean(image.getAttribute("src")?.trim()) && !image.classList.contains("ProseMirror-separator");

export const loadPublishImage = async (source: string) => {
  const normalized = toApiResourceUrl(source);
  const base = getConfiguredDesktopApiBaseUrl() || window.location.origin;
  const url = new URL(normalized, `${base}/`);
  const ownOrigin = url.origin === new URL(base).origin || url.origin === window.location.origin;
  // Relative resource requests use the authenticated client, including desktop
  // bearer tokens. Never forward instance credentials to an external image host.
  const response = ownOrigin && /^\/api\/v1\/resources\/[^/]+\/blob$/.test(url.pathname)
    ? await api.getResourceResponse(`${url.pathname}${url.search}`)
    : await fetch(url.href, { credentials: "same-origin" });
  if (!response.ok) throw new Error(`Could not fetch image (${response.status})`);
  return preparePublishImage(await response.blob());
};

export const embedImagesForWeChat = async (
  root: HTMLElement,
  uploadImage = createConfiguredPublishImageUploader(),
) => {
  const images = Array.from(root.querySelectorAll<HTMLImageElement>("img")).filter(isContentImage);
  const loaded = new Map<string, Promise<Blob>>();
  for (const image of images) {
    // Formula images carry native Zhihu math metadata; retain that editable path.
    if (image.hasAttribute("data-ee-published-image") || image.matches("img.ztext-math[data-tex]")) continue;
    const source = image.getAttribute("src")?.trim();
    if (!source) continue;
    try {
      let blob = loaded.get(source);
      if (!blob) {
        // Never substitute a canvas snapshot when original bytes are unavailable:
        // that would silently flatten animations to their first frame.
        blob = loadPublishImage(source);
        loaded.set(source, blob);
      }
      image.setAttribute("src", await uploadImage(await blob));
      image.setAttribute("data-ee-published-image", "true");
      image.removeAttribute("srcset");
    } catch (error) {
      if (error instanceof PublishImageError) throw error;
      throw new PublishImageError("upload", { cause: error });
    }
  }
};

const renderKatexHtml = (latex: string, displayMode: boolean) => {
  const trimmed = latex.trim();
  if (!trimmed) return "";
  try {
    return katex.renderToString(trimmed, {
      displayMode,
      throwOnError: false,
      strict: "warn",
      trust: false,
      output: "html",
    });
  } catch {
    return "";
  }
};

const mountMath = (latex: string, kind: "inline" | "block", metrics: WeChatMetrics) => {
  const host = document.createElement("span");
  host.setAttribute("data-ee-math", kind);
  host.setAttribute("data-latex", latex.trim());
  const codeSize = `${noteProseCodeFontSize(metrics.fontSize)}px`;
  const html = renderKatexHtml(latex, kind === "block");
  host.style.cssText = kind === "block"
    ? `display: block; margin: 16px 0; text-align: center; font-size: ${codeSize}; color: ${BODY_COLOR};`
    : `font-size: ${codeSize}; color: ${BODY_COLOR};`;
  if (html) host.innerHTML = html;
  else host.textContent = latex.trim();
  return host;
};

const replaceMathNodes = (root: HTMLElement, metrics: WeChatMetrics) => {
  root.querySelectorAll<HTMLElement>('[data-type="inline-math"], [data-type="block-math"]').forEach((node) => {
    const latex = node.getAttribute("data-latex") ?? "";
    if (!latex.trim()) return;
    const kind = node.getAttribute("data-type") === "block-math" ? "block" : "inline";
    node.replaceWith(mountMath(latex, kind, metrics));
  });

  for (const node of collectTextNodes(root)) {
    const parent = node.parentElement;
    if (!parent || parent.closest("pre, code, [data-ee-math], .katex")) continue;
    if (!node.data.includes("$")) continue;
    const parts = splitMathText(node.data);
    if (parts.length === 1 && typeof parts[0] === "string") continue;
    const fragment = document.createDocumentFragment();
    for (const part of parts) {
      if (typeof part === "string") fragment.append(document.createTextNode(part));
      else fragment.append(mountMath(part.latex, part.kind, metrics));
    }
    node.replaceWith(fragment);
  }
};

const WECHAT_CONTENT_WIDTH = 677;

/**
 * html-to-image copies the target's computed position into the SVG snapshot.
 * A `position: fixed; left: -10000px` target is painted outside that SVG, so
 * WeChat receives a blank PNG and the formula looks missing. Park the offset
 * on a wrapper and snapshot an in-flow mount, same as note-image export.
 */
const placeMathRasterMount = (host: HTMLElement, kind: "inline" | "block") => {
  const sandbox = document.createElement("div");
  sandbox.setAttribute("aria-hidden", "true");
  sandbox.style.cssText = "position: fixed; left: -10000px; top: 0; pointer-events: none;";
  const mount = host.cloneNode(true) as HTMLElement;
  mount.style.position = "static";
  mount.style.left = "auto";
  mount.style.top = "auto";
  mount.style.zIndex = "auto";
  mount.style.margin = "0";
  mount.style.transform = "none";
  mount.style.background = "#ffffff";
  mount.style.color = BODY_COLOR;
  mount.style.display = "inline-block";
  mount.style.width = "max-content";
  mount.style.maxWidth = "none";
  mount.style.padding = kind === "block" ? "8px 4px" : "2px 2px";
  mount.style.boxSizing = "content-box";
  sandbox.appendChild(mount);
  document.body.appendChild(sandbox);
  return { sandbox, mount };
};

const canvasHasInk = (canvas: HTMLCanvasElement) => {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return false;
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let index = 0; index < data.length; index += 4) {
    const alpha = data[index + 3] ?? 0;
    if (alpha < 16) continue;
    const red = data[index] ?? 255;
    const green = data[index + 1] ?? 255;
    const blue = data[index + 2] ?? 255;
    if (red < 250 || green < 250 || blue < 250) return true;
  }
  return false;
};

export const createPublishMathImage = (latex: string, png: string) => {
  const image = document.createElement("img");
  image.alt = latex.trim();
  image.src = png;
  // Zhihu imports ordinary data-URL images as uploads, which fail for formulas.
  // Its math importer consumes data-tex instead, preserving an editable formula.
  // Keep the local PNG for publishing editors that do not understand this marker.
  image.classList.add("ztext-math");
  image.setAttribute("data-tex", latex.trim());
  return image;
};

const rasterizeMathForWeChat = async (root: HTMLElement) => {
  const hosts = Array.from(root.querySelectorAll<HTMLElement>("[data-ee-math]"));
  if (hosts.length === 0) return;
  for (const host of hosts) {
    const kind = host.getAttribute("data-ee-math") === "block" ? "block" : "inline";
    const latex = host.getAttribute("data-latex") || host.textContent || "";
    if (!host.querySelector(".katex")) continue;
    const { sandbox, mount } = placeMathRasterMount(host, kind);
    try {
      await document.fonts?.ready;
      const canvas = await toCanvas(mount, {
        backgroundColor: "#ffffff",
        cacheBust: false,
        pixelRatio: 2,
        style: {
          position: "static",
          left: "0px",
          top: "0px",
          margin: "0px",
          transform: "none",
        },
      });
      if (canvas.width < 2 || canvas.height < 2 || !canvasHasInk(canvas)) continue;
      const cssWidth = Math.max(1, Math.round(canvas.width / 2));
      const cssHeight = Math.max(1, Math.round(canvas.height / 2));
      const image = createPublishMathImage(latex, canvas.toDataURL("image/png"));
      if (kind === "block") {
        const width = Math.min(cssWidth, WECHAT_CONTENT_WIDTH);
        const height = Math.max(1, Math.round(cssHeight * (width / cssWidth)));
        image.width = width;
        image.height = height;
        image.style.cssText = `display: block; max-width: 100%; width: ${width}px; height: auto; margin: 16px auto; border: 0; border-radius: 0; background: #ffffff;`;
      } else {
        image.width = cssWidth;
        image.height = cssHeight;
        image.style.cssText = `display: inline-block; max-width: 100%; width: ${cssWidth}px; height: ${cssHeight}px; margin: 0 1px; border: 0; border-radius: 0; background: #ffffff; vertical-align: middle;`;
      }
      host.replaceWith(image);
    } catch {
      // Keep the KaTeX HTML so a failed snapshot never drops the formula.
    } finally {
      sandbox.remove();
    }
  }
};

const readCssNumber = (value: string | undefined, fallback: number) => {
  const parsed = Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const readPaletteColor = (style: CSSStyleDeclaration, name: string) => style.getPropertyValue(name).trim();

export const readEditorCopyContext = (from?: HTMLElement | null) => {
  const container = from?.closest<HTMLElement>("[data-note-palette]")
    ?? from?.closest<HTMLElement>("[data-editor-theme]")
    ?? document.querySelector<HTMLElement>("[data-note-palette], [data-editor-theme]");
  const style = container ? getComputedStyle(container) : null;
  const fontSize = readCssNumber(style?.getPropertyValue("--editor-body-font-size"), DEFAULT_NOTE_PROSE_FONT_SIZE);
  const lineHeight = parseNoteProseLineHeight(style?.getPropertyValue("--editor-body-line-height").trim())
    ?? DEFAULT_NOTE_PROSE_LINE_HEIGHT;
  const palette = container?.dataset.notePalette;
  let colors: NoteProsePaletteColors | null = null;
  if (style && palette && palette !== "native") {
    // Publishing uses a light surface even when the editor is in dark mode.
    const accent = readPaletteColor(style, "--note-palette-light-accent")
      || readPaletteColor(style, "--note-palette-accent");
    const text = readPaletteColor(style, "--note-palette-text");
    if (accent && text) {
      colors = {
        accent,
        text,
        muted: readPaletteColor(style, "--note-palette-muted") || text,
        surface: readPaletteColor(style, "--note-palette-surface") || "#f8fafc",
        divider: readPaletteColor(style, "--note-palette-divider") || "#e5e7eb",
        link: readPaletteColor(style, "--note-palette-link") || accent,
        codeBackground: readPaletteColor(style, "--note-palette-code-bg") || "#f6f8fa",
        codeText: readPaletteColor(style, "--note-palette-code-text") || text,
        background: readPaletteColor(style, "--note-palette-bg") || "#ffffff",
      };
    }
  }
  const customStyleTag = container?.querySelector<HTMLStyleElement>("style[data-theme-custom-css]");
  const storedStyle = readNoteProseStylePreference();
  const proseStyle: PublishProseStyle = {
    paragraphSpacing: parseNoteProseParagraphSpacing(readCssNumber(style?.getPropertyValue("--editor-paragraph-spacing"), storedStyle.paragraphSpacing)) ?? storedStyle.paragraphSpacing,
    textAlign: parseNoteProseTextAlign(style?.getPropertyValue("--editor-body-text-align").trim()) ?? storedStyle.textAlign,
    letterSpacing: parseNoteProseLetterSpacing(style?.getPropertyValue("--editor-body-letter-spacing").trim()) ?? storedStyle.letterSpacing,
    headingStyle: parseNoteProseHeadingStyle(container?.dataset.noteHeadingStyle) ?? storedStyle.headingStyle,
    quoteStyle: parseNoteProseQuoteStyle(container?.dataset.noteQuoteStyle) ?? storedStyle.quoteStyle,
    emphasisStyle: parseNoteProseEmphasisStyle(container?.dataset.noteEmphasisStyle) ?? storedStyle.emphasisStyle,
    coverTags: readNoteCoverTags(container?.dataset.noteTags),
    showMagazineCover: container?.dataset.noteMagazineCover === "true",
    showChapterNavigation: container?.dataset.noteChapterNavigation === "true",
  };
  return {
    fontSize,
    lineHeight,
    colors,
    accentOnly: Boolean(palette && palette !== "native"),
    customCss: customStyleTag?.dataset.originalCss || "",
    proseStyle,
    noteTitle: container?.dataset.noteTitle?.trim() || "",
  };
};

export const preparePublishArticle = (
  html: string,
  from?: HTMLElement | null,
) => {
  // Zhihu treats a wrapping div as one text block, flattening nested headings
  // and paragraphs. A section retains the shared styles and block semantics.
  const root = document.createElement("section");
  root.innerHTML = html;
  flattenDetailsForLinearHtml(root);
  const context = readEditorCopyContext(from);
  if (context.proseStyle.showMagazineCover && context.noteTitle && !root.querySelector("h1")) {
    const coverH1 = document.createElement("h1");
    coverH1.textContent = context.noteTitle;
    root.insertBefore(coverH1, root.firstChild);
  }
  const metrics = { fontSize: context.fontSize, lineHeight: context.lineHeight };
  applyInlineStyles(
    root,
    metrics,
    context.colors,
    context.customCss,
    context.accentOnly,
    context.proseStyle,
  );
  root.querySelectorAll<HTMLElement>("[data-edgeever-callout]").forEach((block) => {
    const variant = block.getAttribute("data-edgeever-callout");
    const color = variant === "warning" ? "#b45309" : variant === "success" ? "#0e7490" : variant === "tip" ? "#7c3aed" : "#2563eb";
    block.style.cssText = `border-left: 4px solid ${color}; background: #f8fafc; border-radius: 6px; padding: 12px 16px; margin: 16px 0;`;
  });
  replaceMathNodes(root, metrics);
  convertTaskLists(root, context.colors?.accent ?? null);
  highlightCodeForWeChat(root);
  neutralizeWeChatTopics(root);
  convertImageGalleriesForWeChat(root);
  return root;
};

export const prepareMarkdownPublishArticle = (markdown: string, from?: HTMLElement | null) => {
  const source = embedMarkdownMath(markdown);
  const html = source.includes(":::") && source.split(/\r?\n/).some((line) => CALLOUT_OPEN.test(line))
    ? safeMarkdownPreview(source)
    : marked.parse(source, { async: false, gfm: true, breaks: false });
  if (typeof html !== "string") {
    throw new Error("Markdown parser returned a promise");
  }
  return preparePublishArticle(html, from);
};

export const buildWeChatClipboardHtml = async (editor: Editor) => {
  const container = preparePublishArticle(editor.getHTML(), editor.view.dom);
  const uploadImage = createConfiguredPublishImageUploader();
  await rasterizeMathForWeChat(container);
  await embedMermaidForWeChat(container, editor, uploadImage);
  await rasterizePublishOrnamentsForWeChat(container);
  await embedImagesForWeChat(container, uploadImage);
  return container.outerHTML;
};

export const copyEditorToWeChat = async (editor: Editor) =>
  copyHtmlToClipboard(await buildWeChatClipboardHtml(editor), editor.getText({ blockSeparator: "\n" }));

export const buildMarkdownWeChatHtml = async (markdown: string) => {
  const container = prepareMarkdownPublishArticle(markdown);
  const uploadImage = createConfiguredPublishImageUploader();
  await rasterizeMathForWeChat(container);
  await embedMermaidForWeChat(container, undefined, uploadImage);
  await rasterizePublishOrnamentsForWeChat(container);
  await embedImagesForWeChat(container, uploadImage);
  return { html: container.outerHTML, text: container.textContent ?? "" };
};

export const copyMarkdownToWeChat = async (markdown: string) => {
  const { html, text } = await buildMarkdownWeChatHtml(markdown);
  await copyHtmlToClipboard(html, text);
};
