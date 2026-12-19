import {
  PHONE_ARTICLE_RHYTHM,
  PUBLISH_LAYOUT_CHROME,
  resolvePublishRhythm,
  type PublishLayoutId,
  type PublishPalette,
  type PublishSurface,
} from "./publish-layout-palettes";

const hexToRgbChannels = (hex: string) => {
  const value = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return "22 160 110";
  return [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16)).join(" ");
};

export const publishColorCssVars = (
  palette: PublishPalette,
  host: "editor" | "article" = "editor",
): Record<string, string> => ({
  "--publish-accent": palette.accent,
  "--publish-accent-soft": palette.accentSoft,
  "--publish-accent-border": palette.accentBorder,
  "--publish-accent-grid": palette.accentGrid,
  "--publish-text": palette.text,
  "--publish-text-strong": palette.textStrong,
  "--publish-text-muted": palette.textMuted,
  "--publish-surface": palette.surface,
  "--publish-divider": palette.divider,
  "--publish-link": palette.link,
  "--publish-code-bg": palette.codeBg,
  "--publish-code-text": palette.codeText,
  "--publish-bg": palette.bg,
  "--brand-green-rgb": hexToRgbChannels(palette.accent),
  "--brand-green-hover-rgb": hexToRgbChannels(palette.link),
  "--brand-green-200-rgb": hexToRgbChannels(palette.accentBorder),
  "--brand-green-300-rgb": hexToRgbChannels(palette.accent),
  "--brand-green-600-rgb": hexToRgbChannels(palette.link),
  "--memo-content-divider-color": palette.accentBorder,
  ...(host === "article"
    ? {
        "--brand-green": palette.accent,
        "--brand-green-hover": palette.link,
        "--brand-green-muted": palette.accentSoft,
        "--brand-green-soft": palette.surface,
        "--brand-green-border": palette.accentBorder,
        "--brand-green-text": palette.link,
      }
    : {}),
});

export const formatPublishCss = (declarations: Record<string, string | undefined>) =>
  Object.entries(declarations)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].length > 0)
    .map(([property, value]) => `${property}: ${value}`)
    .join("; ");

export type PublishTagStyles = Record<string, string>;

const quoteStyleRules = (
  layout: PublishLayoutId,
  palette: PublishPalette,
  phone: boolean,
): Record<string, string> => {
  const chrome = PUBLISH_LAYOUT_CHROME[layout];
  const bottom = phone ? "14px" : "28px";
  const pad = phone ? "10px 12px" : "16px 18px";
  switch (chrome.quote) {
    case "grid-card":
      return {
        margin: `0 0 ${bottom}`,
        padding: phone ? "14px 14px 16px 18px" : "18px 16px 20px 22px",
        border: `1px solid ${palette.accentBorder}`,
        "border-radius": "18px",
        "background-color": palette.surface,
        "background-image": `linear-gradient(to right, ${palette.accentGrid} 1px, transparent 1px), linear-gradient(to bottom, ${palette.accentGrid} 1px, transparent 1px)`,
        "background-size": "30px 30px",
        color: palette.textMuted,
      };
    case "panel":
      return {
        margin: `0 0 ${bottom}`,
        padding: pad,
        border: `1px solid ${palette.accentBorder}`,
        "border-radius": "10px",
        background: palette.surface,
        color: palette.textMuted,
      };
    case "marks":
      return {
        margin: `0 0 ${bottom}`,
        padding: phone ? "12px 14px 14px" : "16px 18px 18px",
        border: `1px solid ${palette.accentBorder}`,
        "border-radius": "12px",
        background: palette.accentSoft,
        color: palette.textMuted,
      };
    case "rule-thick":
      return {
        margin: `0 0 ${bottom}`,
        padding: phone ? "8px 0 8px 14px" : "6px 0 6px 16px",
        "border-left": `4px solid ${palette.accent}`,
        background: "transparent",
        color: palette.textMuted,
      };
    case "banner":
      return {
        margin: "0",
        padding: phone ? "12px 14px 14px" : "14px 16px 16px",
        border: "0",
        background: palette.accentSoft,
        color: palette.textMuted,
      };
    case "labeled":
      return {
        margin: `0 0 ${bottom}`,
        padding: "0",
        border: "0",
        background: "transparent",
        color: palette.textStrong,
        "text-align": "center",
        "font-weight": "600",
      };
    case "italic-center":
      return {
        margin: `0 0 ${bottom}`,
        padding: phone ? "4px 8px" : "4px 24px",
        border: "0",
        background: "transparent",
        color: palette.textMuted,
        "font-style": "italic",
        "text-align": "center",
      };
    case "italic-rule":
      return {
        margin: `0 0 ${bottom}`,
        padding: phone ? "12px 4px" : "18px 8px",
        "border-top": `1px solid ${palette.accentBorder}`,
        "border-bottom": `1px solid ${palette.accentBorder}`,
        background: palette.surface,
        color: palette.textMuted,
        "font-style": "italic",
      };
    case "rule":
    default:
      return {
        margin: `0 0 ${bottom}`,
        padding: phone ? "4px 0 4px 12px" : "4px 0 4px 16px",
        "border-left": `3px solid ${palette.accent}`,
        background: "transparent",
        color: palette.textMuted,
      };
  }
};

export const buildPublishStyles = (
  layout: PublishLayoutId,
  palette: PublishPalette,
  surface: PublishSurface = "desktop",
): PublishTagStyles => {
  const rhythm = resolvePublishRhythm(layout, surface);
  const phone = surface === "phone";
  const chrome = PUBLISH_LAYOUT_CHROME[layout];
  const h1Weight = layout === "letter" || layout === "guide" || layout === "stance" ? "800" : "700";
  const h2Rules =
    layout === "blueprint"
      ? { "border-left": `3px solid ${palette.accent}`, "padding-left": "12px" }
      : layout === "grove"
        ? { "display": "inline-block", "border-bottom": `2px solid ${palette.accent}`, "padding-bottom": "6px" }
        : {};
  const h3Rules =
    chrome.small === "bookmark"
      ? { "text-align": "center" }
      : chrome.small === "bar"
        ? { "border-left": `3px solid ${palette.accent}`, "padding-left": "10px" }
        : chrome.small === "slash"
          ? { "text-align": "center", color: palette.accent }
          : {};
  const quote = quoteStyleRules(layout, palette, phone);

  return {
    root: formatPublishCss({
      "font-family": "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
      "font-size": rhythm.fontSize,
      "line-height": rhythm.lineHeight,
      "letter-spacing": rhythm.letterSpacing,
      color: palette.text,
      "background-color": palette.bg,
      "word-break": "break-word",
    }),
    p: formatPublishCss({
      margin: `0 0 ${rhythm.paragraphSpacing}`,
      padding: "0",
      "line-height": rhythm.lineHeight,
      "letter-spacing": rhythm.letterSpacing,
      "font-size": rhythm.fontSize,
      color: palette.text,
    }),
    h1: formatPublishCss({
      "text-align": chrome.h1Align,
      margin: phone ? "0 0 12px" : "0 0 18px",
      "font-size": phone
        ? PHONE_ARTICLE_RHYTHM.h1Size
        : layout === "journal" || layout === "zen"
          ? "26px"
          : "24px",
      "line-height": phone ? "1.4" : "1.35",
      "letter-spacing": rhythm.headingLetterSpacing,
      "font-weight": h1Weight,
      color: palette.textStrong,
    }),
    h2: formatPublishCss({
      margin: phone ? "18px 0 10px" : "28px 0 16px",
      "font-size": phone ? PHONE_ARTICLE_RHYTHM.h2Size : "20px",
      "line-height": "1.35",
      "letter-spacing": rhythm.headingLetterSpacing,
      "font-weight": phone ? "600" : "700",
      color: palette.textStrong,
      "text-align": "left",
      ...h2Rules,
    }),
    h3: formatPublishCss({
      margin: phone ? "14px 0 8px" : "24px 0 12px",
      "font-size": phone ? PHONE_ARTICLE_RHYTHM.h3Size : layout === "letter" ? "15px" : "16px",
      "line-height": "1.45",
      "letter-spacing": rhythm.headingLetterSpacing,
      "font-weight": "700",
      color: chrome.small === "slash" ? palette.accent : palette.textStrong,
      ...h3Rules,
    }),
    h4: formatPublishCss({
      margin: phone ? "12px 0 6px" : "20px 0 10px",
      "font-size": phone ? PHONE_ARTICLE_RHYTHM.h4Size : "14px",
      "line-height": "1.5",
      "letter-spacing": rhythm.headingLetterSpacing,
      "font-weight": "700",
      color: palette.textStrong,
    }),
    h5: formatPublishCss({
      margin: phone ? "10px 0 6px" : "16px 0 8px",
      "font-size": phone ? PHONE_ARTICLE_RHYTHM.h5Size : "13px",
      "line-height": "1.5",
      "letter-spacing": rhythm.headingLetterSpacing,
      "font-weight": "700",
      color: palette.textStrong,
    }),
    h6: formatPublishCss({
      margin: phone ? "10px 0 6px" : "14px 0 8px",
      "font-size": phone ? PHONE_ARTICLE_RHYTHM.h6Size : "13px",
      "line-height": "1.5",
      "letter-spacing": rhythm.headingLetterSpacing,
      "font-weight": "700",
      color: palette.textMuted,
    }),
    blockquote: formatPublishCss({
      "line-height": rhythm.lineHeight,
      "letter-spacing": rhythm.letterSpacing,
      ...quote,
    }),
    ul: formatPublishCss({
      margin: "0 0 1em",
      "padding-left": "1.6em",
      "line-height": rhythm.lineHeight,
      "letter-spacing": rhythm.letterSpacing,
      color: palette.text,
    }),
    ol: formatPublishCss({
      margin: "0 0 1em",
      "padding-left": "1.6em",
      "letter-spacing": rhythm.letterSpacing,
      "line-height": rhythm.lineHeight,
      color: palette.text,
    }),
    li: formatPublishCss({
      margin: "0.25em 0",
      "line-height": rhythm.lineHeight,
      "letter-spacing": rhythm.letterSpacing,
      color: palette.text,
    }),
    a: formatPublishCss({
      color: palette.link,
      "text-decoration": "underline",
    }),
    strong: formatPublishCss({
      "font-weight": "700",
      color: chrome.strongAccent ? palette.accent : palette.textStrong,
    }),
    em: formatPublishCss({
      "font-style": "italic",
      color: palette.textMuted,
    }),
    del: formatPublishCss({
      "text-decoration": "line-through",
      color: palette.textMuted,
    }),
    code: formatPublishCss({
      padding: "0.15em 0.35em",
      "border-radius": "3px",
      background: palette.codeBg,
      color: palette.codeText,
      "font-family": "Menlo, Consolas, monospace",
      "font-size": "0.9em",
    }),
    pre: formatPublishCss({
      margin: "1em 0",
      padding: "12px 14px",
      overflow: "hidden",
      "border-radius": "6px",
      background: palette.codeBg,
      color: palette.text,
      "line-height": "1.6",
      "text-align": "left",
      border: `1px solid ${palette.accentBorder}`,
    }),
    hr: formatPublishCss({
      margin: "28px auto",
      border: "0",
      "border-top": `1px solid ${palette.divider}`,
      width: layout === "letter" ? "42%" : "100%",
    }),
    table: formatPublishCss({
      width: "100%",
      margin: "1em 0",
      "border-collapse": "collapse",
      "font-size": "14px",
      "line-height": "1.6",
    }),
    th: formatPublishCss({
      padding: "8px",
      border: `1px solid ${palette.accentBorder}`,
      background: palette.accentSoft,
      "font-weight": "700",
      "text-align": "left",
      color: palette.textStrong,
    }),
    td: formatPublishCss({
      padding: "8px",
      border: `1px solid ${palette.divider}`,
      "text-align": "left",
      color: palette.text,
    }),
    img: formatPublishCss({
      display: "block",
      "max-width": "100%",
      height: "auto",
      margin: "1em auto",
    }),
  };
};

export const THEME_BLOCK_LABELS: Record<string, string> = {
  intro: "引言",
  "key-point": "重点观点",
  callout: "提示",
  chapter: "章节",
};

export const themeBlockStyles = (
  kind: string,
  palette: PublishPalette,
  layout: PublishLayoutId,
  surface: PublishSurface = "desktop",
) => {
  const phone = surface === "phone";
  const label = phone
    ? `padding: 8px 12px 0; color: ${palette.accent}; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; margin: 0;`
    : `padding: 10px 14px 0; color: ${palette.accent}; font-size: 12px; font-weight: 700; letter-spacing: 1px; margin: 0;`;
  if (kind === "chapter") {
    return {
      block: `margin: 28px 0 16px; padding: 0 0 4px; border-top: 3px solid ${palette.accent}; color: ${palette.textStrong};`,
      label: `padding: 10px 0 0; color: ${palette.accent}; font-size: 12px; font-weight: 700; letter-spacing: 2px; margin: 0;`,
    };
  }
  if (layout === "letter" || kind === "key-point") {
    return {
      block: phone
        ? `margin: 12px 0; padding: 0 0 2px; border: 1px solid ${palette.accentBorder}; border-radius: 8px; background: ${palette.surface}; color: ${palette.text};`
        : `margin: 20px 0; padding: 0 0 4px; border: 1px solid ${palette.accentBorder}; border-radius: 12px; background: ${palette.surface}; color: ${palette.text};`,
      label,
    };
  }
  if (kind === "callout") {
    return {
      block: `margin: 20px 0; padding: 0 0 4px; border: 1px dashed ${palette.accentBorder}; background: ${palette.accentSoft}; color: ${palette.text};`,
      label,
    };
  }
  return {
    block: phone
      ? `margin: 12px 0; padding: 0 0 2px; border-left: 3px solid ${palette.accent}; background: ${palette.accentSoft}; color: ${palette.text};`
      : `margin: 20px 0; padding: 0 0 4px; border-left: 5px solid ${palette.accent}; background: ${palette.accentSoft}; color: ${palette.text};`,
    label,
  };
};

export const collectPublishStyleText = (styles: PublishTagStyles) => Object.values(styles).join(" ");

export const assertWeChatSafeCss = (source: string) => {
  const forbidden = [
    /var\s*\(/i,
    /\bdisplay\s*:\s*flex\b/i,
    /\bdisplay\s*:\s*grid\b/i,
    /\bposition\s*:\s*(absolute|fixed|sticky)\b/i,
    /::?(?:before|after)\b/i,
    /url\s*\(/i,
  ];
  return forbidden.every((pattern) => !pattern.test(source));
};
