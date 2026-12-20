import {
  PUBLISH_LAYOUT_ORNAMENTS,
  publishOrnamentCssVars,
  publishOrnamentDataUri,
  type PublishOrnamentId,
} from "./publish-ornaments";
import {
  DEFAULT_PUBLISH_PALETTE,
  PUBLISH_LAYOUT_CHROME,
  PUBLISH_PALETTES,
  planHeadingDecoration,
  readPublishLayoutPreference,
  readPublishPalettePreference,
  resolvePublishRhythm,
  type PublishLayoutChrome,
  type PublishLayoutId,
  type PublishPalette,
  type PublishPaletteId,
  type PublishSurface,
  type PublishTitleRule,
} from "./publish-layout-palettes";
import {
  THEME_BLOCK_LABELS,
  buildPublishStyles,
  formatPublishCss as css,
  publishColorCssVars,
  themeBlockStyles,
} from "./publish-layout-styles";

export {
  DEFAULT_PUBLISH_LAYOUT,
  DEFAULT_PUBLISH_PALETTE,
  PAPER_EDITOR_THEME_IDS,
  PAPER_EDITOR_THEME_PALETTES,
  PHONE_ARTICLE_RHYTHM,
  PUBLISH_LAYOUT_CHANGED_EVENT,
  PUBLISH_LAYOUT_CHROME,
  PUBLISH_LAYOUT_IDS,
  PUBLISH_LAYOUT_RHYTHM,
  PUBLISH_LAYOUT_STORAGE_KEY,
  PUBLISH_PALETTES,
  PUBLISH_PALETTE_IDS,
  PUBLISH_PALETTE_STORAGE_KEY,
  formatChapterIndex,
  isPaperEditorTheme,
  isPublishLayoutId,
  isPublishPaletteId,
  planHeadingDecoration,
  readPublishLayoutPreference,
  readPublishPalettePreference,
  resolvePaperEditorTheme,
  resolveStoredPublishLayout,
  resolveStoredPublishPalette,
  writePublishLayoutPreference,
  writePublishPalettePreference,
  type PublishChapterStyle,
  type PublishHeadingKind,
  type PublishLayoutChrome,
  type PublishLayoutId,
  type PublishPalette,
  type PublishPaletteId,
  type PublishQuoteStyle,
  type PublishRhythm,
  type PublishSmallHeadingStyle,
  type PublishSurface,
  type PublishTitleRule,
} from "./publish-layout-palettes";

export {
  assertWeChatSafeCss,
  buildPublishStyles,
  collectPublishStyleText,
  publishColorCssVars,
  type PublishTagStyles,
} from "./publish-layout-styles";

export const publishEditorCssVars = (
  layout: PublishLayoutId,
  paletteId: PublishPaletteId,
  surface: PublishSurface = "desktop",
): Record<string, string> => {
  const rhythm = resolvePublishRhythm(layout, surface);
  const palette = PUBLISH_PALETTES[paletteId] ?? PUBLISH_PALETTES[DEFAULT_PUBLISH_PALETTE];
  return {
    "--editor-body-font-size": rhythm.fontSize,
    "--editor-body-line-height": rhythm.lineHeight,
    "--editor-paragraph-spacing": rhythm.paragraphSpacing,
    "--editor-letter-spacing": rhythm.letterSpacing,
    "--editor-heading-letter-spacing": rhythm.headingLetterSpacing,
    ...publishColorCssVars(palette),
    ...publishOrnamentCssVars(),
  };
};

const isChromeElement = (element: HTMLElement) => element.getAttribute("data-ee-publish-chrome") === "true";

const SERIF_STACK = "Georgia, 'Times New Roman', serif";

const chromeNode = (doc: Document, tag: string, text: string, style: string) => {
  const node = doc.createElement(tag);
  node.setAttribute("data-ee-publish-chrome", "true");
  node.textContent = text;
  node.style.cssText = style;
  return node;
};

const chromeOrnament = (doc: Document, id: PublishOrnamentId, color: string, style: string) => {
  const image = doc.createElement("img");
  image.setAttribute("data-ee-publish-chrome", "true");
  image.setAttribute("data-ee-publish-ornament", id);
  image.alt = "";
  image.src = publishOrnamentDataUri(id, color);
  image.style.cssText = style;
  return image;
};

const wrapBlock = (element: HTMLElement, attr: string, value: string) => {
  if (element.parentElement?.getAttribute(attr) === value) return element.parentElement;
  const wrapper = element.ownerDocument.createElement("section");
  wrapper.setAttribute(attr, value);
  element.parentNode?.insertBefore(wrapper, element);
  wrapper.appendChild(element);
  return wrapper;
};

const wrapHeading = (heading: HTMLElement) => wrapBlock(heading, "data-ee-publish-heading", heading.tagName.toLowerCase());

const appendTitleRule = (
  wrapper: HTMLElement,
  palette: PublishPalette,
  phone: boolean,
  kind: PublishTitleRule,
  align: "left" | "center",
  ornament?: PublishOrnamentId,
) => {
  if (kind === "none") return;
  if (ornament) {
    wrapper.appendChild(
      chromeOrnament(
        wrapper.ownerDocument,
        ornament,
        palette.accent,
        css({
          display: "block",
          width: phone ? "112px" : "148px",
          height: "auto",
          margin: align === "center" ? "8px auto 0" : "8px 0 0",
          padding: "0",
          border: "0",
        }),
      ),
    );
    return;
  }
  const bar = chromeNode(
    wrapper.ownerDocument,
    "p",
    "",
    css({
      width: kind === "brush" ? (align === "center" ? "42%" : "72px") : "42px",
      height: "3px",
      margin: align === "center" ? "8px auto 0" : "8px 0 0",
      padding: "0",
      border: "0",
      background: palette.accent,
      "font-size": "0",
      "line-height": "0",
    }),
  );
  wrapper.appendChild(bar);
  if (phone) bar.style.marginTop = "6px";
};

const decorateTitle = (
  heading: HTMLElement,
  chrome: PublishLayoutChrome,
  palette: PublishPalette,
  phone: boolean,
  layout: PublishLayoutId,
) => {
  const ornaments = PUBLISH_LAYOUT_ORNAMENTS[layout];
  const wrapper = wrapHeading(heading);
  wrapper.style.cssText = css({
    margin: phone ? "0 0 16px" : "0 0 24px",
    padding: "0",
  });
  heading.style.margin = "0";
  if (chrome.kicker) {
    wrapper.insertBefore(
      chromeNode(
        heading.ownerDocument,
        "p",
        chrome.kicker,
        css({
          margin: "0 0 8px",
          padding: "0",
          color: palette.accent,
          "font-size": "11px",
          "font-weight": "600",
          "letter-spacing": "0.16em",
          "line-height": "1.4",
        }),
      ),
      heading,
    );
  }
  if (ornaments?.titleEnd) {
    const table = heading.ownerDocument.createElement("table");
    table.style.cssText = css({
      width: "auto",
      "max-width": "100%",
      "border-collapse": "collapse",
      margin: chrome.h1Align === "center" ? "0 auto" : "0",
      padding: "0",
      border: "0",
    });
    const row = heading.ownerDocument.createElement("tr");
    const titleCell = heading.ownerDocument.createElement("td");
    titleCell.style.cssText = "padding:0;border:0;vertical-align:middle;";
    titleCell.appendChild(heading);
    const markCell = heading.ownerDocument.createElement("td");
    markCell.setAttribute("data-ee-publish-chrome", "true");
    markCell.style.cssText = "padding:0 0 0 8px;border:0;vertical-align:middle;width:1%;";
    markCell.appendChild(
      chromeOrnament(
        heading.ownerDocument,
        ornaments.titleEnd,
        palette.accent,
        css({
          display: "block",
          width: phone ? "22px" : "28px",
          height: "auto",
          margin: "0",
          padding: "0",
          border: "0",
        }),
      ),
    );
    row.appendChild(titleCell);
    row.appendChild(markCell);
    table.appendChild(row);
    wrapper.appendChild(table);
  }
  appendTitleRule(wrapper, palette, phone, chrome.h1Rule, chrome.h1Align, ornaments?.titleRule);
  if (chrome.h1Vol) {
    wrapper.appendChild(
      chromeNode(
        heading.ownerDocument,
        "p",
        "VOL. 01",
        css({
          margin: "6px 0 0",
          padding: "0",
          color: palette.textMuted,
          "font-size": "11px",
          "font-weight": "600",
          "letter-spacing": "0.14em",
        }),
      ),
    );
  }
};

const asideNumberTable = (
  heading: HTMLElement,
  number: string,
  palette: PublishPalette,
  phone: boolean,
  options: {
    serif?: boolean;
    part?: boolean;
    badge?: boolean;
    mark?: PublishOrnamentId;
    end?: PublishOrnamentId;
  },
) => {
  const wrapper = wrapHeading(heading);
  wrapper.style.cssText = css({
    margin: phone ? "18px 0 12px" : "28px 0 16px",
    padding: "0",
  });
  const doc = heading.ownerDocument;
  const table = doc.createElement("table");
  table.style.cssText = "width:100%;border-collapse:collapse;margin:0;padding:0;border:0;";
  const row = doc.createElement("tr");
  const numberCell = doc.createElement("td");
  numberCell.setAttribute("data-ee-publish-chrome", "true");
  numberCell.style.cssText = css({
    width: options.badge ? "1%" : "1%",
    padding: options.badge ? "0 10px 0 0" : "0 12px 0 0",
    "vertical-align": "middle",
    "white-space": "nowrap",
    border: "0",
  });
  const numberLabel = chromeNode(
    doc,
    "p",
    number,
    options.badge
      ? css({
          margin: "0",
          padding: phone ? "5px 8px" : "6px 8px",
          color: "#ffffff",
          background: palette.accent,
          "border-radius": "6px",
          "font-size": phone ? "13px" : "14px",
          "font-weight": "700",
          "line-height": "1",
          "text-align": "center",
          "white-space": "nowrap",
        })
      : css({
          margin: "0",
          padding: "0",
          color: palette.accent,
          "font-family": options.serif ? SERIF_STACK : "inherit",
          "font-size": phone ? "28px" : options.serif ? "42px" : "34px",
          "font-style": options.serif ? "italic" : "normal",
          "font-weight": "700",
          "line-height": "1",
          "white-space": "nowrap",
        }),
  );
  numberCell.appendChild(numberLabel);
  if (options.part) {
    numberCell.appendChild(
      chromeNode(
        doc,
        "p",
        "PART",
        css({
          margin: "4px 0 0",
          padding: "0",
          color: palette.accent,
          "font-size": "10px",
          "font-weight": "700",
          "letter-spacing": "0.16em",
          "line-height": "1",
        }),
      ),
    );
  }
  const titleCell = doc.createElement("td");
  titleCell.style.cssText = "vertical-align:middle;padding:0;border:0;";
  heading.style.margin = "0";
  heading.style.padding = "0";
  titleCell.appendChild(heading);
  row.appendChild(numberCell);
  if (options.mark) {
    const markCell = doc.createElement("td");
    markCell.setAttribute("data-ee-publish-chrome", "true");
    markCell.style.cssText = "vertical-align:middle;padding:0 8px 0 0;border:0;width:1%;";
    markCell.appendChild(
      chromeOrnament(
        doc,
        options.mark,
        palette.accent,
        css({
          display: "block",
          width: phone ? "18px" : "22px",
          height: "auto",
          margin: "0",
          padding: "0",
          border: "0",
        }),
      ),
    );
    row.appendChild(markCell);
  }
  row.appendChild(titleCell);
  if (options.end) {
    const endCell = doc.createElement("td");
    endCell.setAttribute("data-ee-publish-chrome", "true");
    endCell.style.cssText = "vertical-align:middle;padding:0 0 0 8px;border:0;width:1%;";
    endCell.appendChild(
      chromeOrnament(
        doc,
        options.end,
        palette.accent,
        css({
          display: "block",
          width: phone ? "22px" : "26px",
          height: "auto",
          margin: "0",
          padding: "0",
          border: "0",
        }),
      ),
    );
    row.appendChild(endCell);
  }
  table.appendChild(row);
  wrapper.appendChild(table);
  return wrapper;
};

const decorateChapter = (
  heading: HTMLElement,
  chapterLabel: string,
  chrome: PublishLayoutChrome,
  palette: PublishPalette,
  phone: boolean,
  layout: PublishLayoutId,
) => {
  const stacked = (lines: Array<{ text: string; style: string }>) => {
    const wrapper = wrapHeading(heading);
    wrapper.style.cssText = css({
      margin: phone ? "18px 0 12px" : "28px 0 16px",
      padding: "0",
    });
    for (const line of lines) {
      wrapper.insertBefore(chromeNode(heading.ownerDocument, "p", line.text, line.style), heading);
    }
    heading.style.margin = "6px 0 0";
    return wrapper;
  };

  const ornaments = PUBLISH_LAYOUT_ORNAMENTS[layout];
  switch (chrome.chapter) {
    case "aside-serif":
      return asideNumberTable(heading, chapterLabel, palette, phone, {
        serif: true,
        mark: ornaments?.chapterMark,
        end: ornaments?.chapterEnd,
      });
    case "aside-part":
      return asideNumberTable(heading, chapterLabel, palette, phone, { serif: true, part: true });
    case "badge":
      return asideNumberTable(heading, chapterLabel, palette, phone, { badge: true });
    case "badge-section": {
      const wrapper = asideNumberTable(heading, chapterLabel, palette, phone, { badge: true });
      const titleCell = wrapper.querySelector("td:last-child");
      if (titleCell && heading.parentElement === titleCell) {
        titleCell.insertBefore(
          chromeNode(
            heading.ownerDocument,
            "p",
            `SECTION ${chapterLabel}`,
            css({
              margin: "0 0 4px",
              padding: "0",
              color: palette.accent,
              "font-size": "11px",
              "font-weight": "700",
              "letter-spacing": "0.14em",
            }),
          ),
          heading,
        );
      }
      return wrapper;
    }
    case "stacked-section":
      return stacked([
        {
          text: chapterLabel,
          style: css({
            margin: "0",
            padding: "0",
            color: palette.accent,
            "font-family": SERIF_STACK,
            "font-size": phone ? "36px" : "52px",
            "font-style": "italic",
            "font-weight": "700",
            "line-height": "0.9",
            "white-space": "nowrap",
          }),
        },
        {
          text: `SECTION ${chapterLabel}`,
          style: css({
            margin: "6px 0 0",
            padding: "0",
            color: palette.textMuted,
            "font-size": "11px",
            "font-weight": "700",
            "letter-spacing": "0.16em",
          }),
        },
      ]);
    case "kicker":
      return stacked([
        {
          text: `${chapterLabel} · CHAPTER ONE`,
          style: css({
            margin: "0",
            padding: "0",
            color: palette.textMuted,
            "font-size": "11px",
            "font-weight": "600",
            "letter-spacing": "0.16em",
          }),
        },
      ]);
    case "issue":
      return stacked([
        {
          text: `NO. ${chapterLabel}`,
          style: css({
            margin: "0",
            padding: "0",
            color: palette.textMuted,
            "font-size": "11px",
            "font-weight": "600",
            "letter-spacing": "0.16em",
          }),
        },
      ]);
    default:
      return wrapHeading(heading);
  }
};

const decorateSmallHeading = (
  heading: HTMLElement,
  chrome: PublishLayoutChrome,
  palette: PublishPalette,
  phone: boolean,
) => {
  const wrapper = wrapHeading(heading);
  wrapper.style.cssText = css({
    margin: phone ? "14px 0 8px" : "24px 0 12px",
    padding: "0",
  });
  heading.style.margin = "0";
  if (chrome.small === "bookmark") {
    heading.style.textAlign = "center";
    const rule = heading.ownerDocument.createElement("table");
    rule.setAttribute("data-ee-publish-chrome", "true");
    rule.style.cssText = "width:160px;margin:10px auto 0;border-collapse:collapse;border:0;";
    const row = heading.ownerDocument.createElement("tr");
    const accent = heading.ownerDocument.createElement("td");
    accent.setAttribute("data-ee-publish-chrome", "true");
    accent.style.cssText = `width:28px;height:0;padding:0;border-top:3px solid ${palette.accent};`;
    const rest = heading.ownerDocument.createElement("td");
    rest.setAttribute("data-ee-publish-chrome", "true");
    rest.style.cssText = `height:0;padding:0;border-top:1px solid ${palette.accentBorder};`;
    row.appendChild(accent);
    row.appendChild(rest);
    rule.appendChild(row);
    wrapper.appendChild(rule);
  }
  if (chrome.small === "slash") {
    wrapper.style.textAlign = "center";
    heading.style.textAlign = "center";
    heading.style.color = palette.accent;
    wrapper.insertBefore(
      chromeNode(
        heading.ownerDocument,
        "p",
        "//",
        css({
          display: "inline-block",
          margin: "0 8px 0 0",
          padding: "0",
          color: palette.accent,
          "font-weight": "800",
        }),
      ),
      heading,
    );
    wrapper.appendChild(
      chromeNode(
        heading.ownerDocument,
        "p",
        "//",
        css({
          display: "inline-block",
          margin: "0 0 0 8px",
          padding: "0",
          color: palette.accent,
          "font-weight": "800",
        }),
      ),
    );
    heading.style.display = "inline";
  }
  if (chrome.small === "dash") {
    wrapper.insertBefore(
      chromeNode(
        heading.ownerDocument,
        "span",
        "—  ",
        css({
          color: palette.textMuted,
          "font-weight": "600",
        }),
      ),
      heading,
    );
    heading.style.display = "inline";
  }
};

const decorateHeadings = (
  root: HTMLElement,
  layout: PublishLayoutId,
  palette: PublishPalette,
  surface: PublishSurface = "desktop",
) => {
  const chrome = PUBLISH_LAYOUT_CHROME[layout];
  const phone = surface === "phone";
  const headings = Array.from(root.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")).filter((heading) => {
    if (heading.closest("table, pre, [data-edgeever-theme-block]")) return false;
    if (heading.closest("[data-ee-publish-heading]")) return false;
    return true;
  });

  let chapterIndex = 0;
  for (const heading of headings) {
    const tag = heading.tagName.toLowerCase();
    const plan = planHeadingDecoration(tag, layout, chapterIndex);
    if (plan.kind === "chapter") chapterIndex += 1;
    if (plan.kind === "title") {
      decorateTitle(heading, chrome, palette, phone, layout);
      continue;
    }
    if (plan.kind === "chapter" && plan.chapterLabel) {
      decorateChapter(heading, plan.chapterLabel, chrome, palette, phone, layout);
      continue;
    }
    if (plan.kind === "small") {
      decorateSmallHeading(heading, chrome, palette, phone);
    }
    const headingRule = PUBLISH_LAYOUT_ORNAMENTS[layout]?.headingRule;
    if (tag === "h2" && headingRule) {
      const wrapper = wrapHeading(heading);
      wrapper.appendChild(
        chromeOrnament(
          heading.ownerDocument,
          headingRule,
          palette.accent,
          css({
            display: "block",
            width: phone ? "72px" : "96px",
            height: "auto",
            margin: "6px 0 0",
            padding: "0",
            border: "0",
          }),
        ),
      );
    }
  }
};

const decorateQuotes = (
  root: HTMLElement,
  layout: PublishLayoutId,
  palette: PublishPalette,
  surface: PublishSurface = "desktop",
) => {
  const chrome = PUBLISH_LAYOUT_CHROME[layout];
  const phone = surface === "phone";
  root.querySelectorAll<HTMLElement>("blockquote").forEach((quote) => {
    if (quote.closest("[data-ee-publish-quote], table, pre, [data-edgeever-theme-block]")) return;
    const wrapper = wrapBlock(quote, "data-ee-publish-quote", chrome.quote);
    wrapper.style.cssText = css({
      margin: phone ? "0 0 14px" : "0 0 28px",
      padding: "0",
    });
    quote.style.margin = "0";
    const ornaments = PUBLISH_LAYOUT_ORNAMENTS[layout];
    if (ornaments?.quoteTape) {
      const tapeRow = chromeNode(
        quote.ownerDocument,
        "p",
        "",
        css({
          margin: phone ? "0 8px -4px 0" : "0 12px -6px 0",
          padding: "0",
          "text-align": "right",
          "font-size": "0",
          "line-height": "0",
        }),
      );
      tapeRow.appendChild(
        chromeOrnament(
          quote.ownerDocument,
          ornaments.quoteTape,
          palette.accent,
          css({
            display: "inline-block",
            width: phone ? "42px" : "54px",
            height: "auto",
            margin: "0",
            padding: "0",
            border: "0",
            transform: "rotate(12deg)",
          }),
        ),
      );
      wrapper.insertBefore(tapeRow, quote);
    }
    if (chrome.quote === "banner" && chrome.quoteBanner) {
      wrapper.style.overflow = "hidden";
      wrapper.style.borderRadius = "8px";
      wrapper.insertBefore(
        chromeNode(
          quote.ownerDocument,
          "p",
          chrome.quoteBanner,
          css({
            margin: "0",
            padding: phone ? "8px 12px" : "9px 16px",
            color: "#ffffff",
            background: palette.accent,
            "font-size": "11px",
            "font-weight": "700",
            "letter-spacing": "0.16em",
          }),
        ),
        quote,
      );
    }
    if (chrome.quote === "labeled" && chrome.quoteBanner) {
      wrapper.insertBefore(
        chromeNode(
          quote.ownerDocument,
          "p",
          chrome.quoteBanner,
          css({
            margin: "0 0 10px",
            padding: "0",
            color: palette.textMuted,
            "font-size": "11px",
            "font-weight": "700",
            "letter-spacing": "0.18em",
            "text-align": "center",
          }),
        ),
        quote,
      );
    }
    if (ornaments?.quoteMark) {
      wrapper.insertBefore(
        chromeOrnament(
          quote.ownerDocument,
          ornaments.quoteMark,
          palette.accent,
          css({
            display: "block",
            width: phone ? "22px" : "28px",
            height: "auto",
            margin: phone ? "0 0 2px 12px" : "0 0 4px 16px",
            padding: "0",
            border: "0",
          }),
        ),
        quote,
      );
    } else if (chrome.quote === "marks" || chrome.quote === "grid-card") {
      wrapper.insertBefore(
        chromeNode(
          quote.ownerDocument,
          "p",
          "“",
          css({
            margin: "0 0 4px",
            padding: "0",
            color: palette.accent,
            "font-family": SERIF_STACK,
            "font-size": phone ? "28px" : "34px",
            "font-weight": "700",
            "line-height": "1",
          }),
        ),
        quote,
      );
    }
    if (chrome.quote === "italic-center") {
      wrapper.appendChild(
        chromeNode(
          quote.ownerDocument,
          "p",
          "—",
          css({
            margin: "8px 0 0",
            padding: "0",
            color: palette.accent,
            "text-align": "center",
            "letter-spacing": "0.2em",
          }),
        ),
      );
    }
  });
};

const applyThemeBlocks = (
  root: HTMLElement,
  layout: PublishLayoutId,
  palette: PublishPalette,
  surface: PublishSurface = "desktop",
) => {
  root.querySelectorAll<HTMLElement>("[data-edgeever-theme-block]").forEach((block) => {
    const kind = block.getAttribute("data-theme-block-kind") || "intro";
    const styles = themeBlockStyles(kind, palette, layout, surface);
    block.style.cssText = `${styles.block}${block.style.cssText}`;
    const label = root.ownerDocument.createElement("p");
    label.setAttribute("data-ee-publish-chrome", "true");
    label.textContent = THEME_BLOCK_LABELS[kind] || "主题组件";
    label.style.cssText = styles.label;
    block.insertBefore(label, block.firstChild);
  });
};

export const applyPublishLayout = (
  root: HTMLElement,
  layout: PublishLayoutId = readPublishLayoutPreference(),
  paletteId: PublishPaletteId = readPublishPalettePreference(),
  surface: PublishSurface = "desktop",
) => {
  const palette = PUBLISH_PALETTES[paletteId] ?? PUBLISH_PALETTES[DEFAULT_PUBLISH_PALETTE];
  const styles = buildPublishStyles(layout, palette, surface);
  root.style.cssText = `${styles.root}; ${css(publishColorCssVars(palette, "article"))}`;

  root.querySelectorAll<HTMLElement>("*").forEach((element) => {
    if (isChromeElement(element)) return;
    if (element.closest("pre") && element.tagName.toLowerCase() !== "pre") return;
    const tagName = element.tagName.toLowerCase();
    const style = styles[tagName];
    if (style) element.style.cssText = `${style}${element.style.cssText}`;
  });

  root.querySelectorAll<HTMLElement>("pre code").forEach((element) => {
    element.style.cssText =
      "padding: 0; background: transparent; color: inherit; font-family: Menlo, Consolas, monospace; font-size: 13px; white-space: pre-wrap;";
  });

  root.querySelectorAll<HTMLElement>("hr[data-edgeever-merge-divider], hr.edgeever-merge-divider").forEach((divider) => {
    divider.style.cssText = css({
      margin: "1.75em 0",
      border: "0",
      "border-top": `2px solid ${palette.accent}`,
    });
  });

  decorateHeadings(root, layout, palette, surface);
  decorateQuotes(root, layout, palette, surface);
  applyThemeBlocks(root, layout, palette, surface);
};
