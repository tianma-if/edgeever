import {
  NOTE_PROSE_HEADING_SCALE,
  type NoteProsePaletteColors,
  type NoteProseStylePreferences,
} from "@edgeever/shared";
import i18n from "i18next";
import { deriveChapterCardLabels, splitCoverTitle } from "@/lib/magazine-header";
import { escapeHtmlAttribute } from "@/lib/wechat-copy-transforms";

export type WeChatMetrics = {
  fontSize: number;
  lineHeight: number;
};

export type PublishProseStyle = NoteProseStylePreferences & {
  coverTags: string;
  showMagazineCover: boolean;
  showChapterNavigation: boolean;
};

export const applyWeChatProseChrome = (
  root: HTMLElement,
  options: {
    metrics: WeChatMetrics;
    colors: NoteProsePaletteColors | null;
    proseStyle: PublishProseStyle;
    accent: string;
    divider: string;
    accentGradient: string;
  },
) => {
  const { metrics, colors, proseStyle, accent, divider, accentGradient } = options;

  // Heading styles must not enable a cover independently of the reading-style toggle.
  if (proseStyle.showMagazineCover) {
    root.querySelectorAll<HTMLElement>("h1").forEach((heading) => {
      if (heading.querySelector("[data-ee-cover-card]")) return;
      const hasInlineMarkup = heading.children.length > 0;
      const split = hasInlineMarkup ? null : splitCoverTitle(heading.textContent?.trim() || i18n.t("common.untitledMemo"));
      const titleHtml = split
        ? [
            `<span data-ee-publish-chrome="true">${escapeHtmlAttribute(split.primary)}</span>`,
            split.highlight
              ? `<span data-ee-publish-chrome="true" style="color: ${colors ? accent : "#6b7280"};">${escapeHtmlAttribute(split.highlight)}</span>`
              : "",
          ].join("")
        : heading.innerHTML;
      heading.style.cssText = `margin: 0 0 28px; padding: 0; background: #ffffff; border: 1.5px solid ${divider}; border-radius: 20px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06);`;
      heading.innerHTML = [
        `<section data-ee-publish-chrome="true" data-ee-cover-card="true" style="padding: 28px 24px 22px;">`,
        ...(proseStyle.coverTags ? [
          `<section data-ee-cover-tags="true" data-ee-publish-chrome="true" style="margin-bottom: 18px; font-size: 11px; line-height: 1.5; overflow-wrap: anywhere; word-break: break-word;">`,
          `<span data-ee-publish-chrome="true" style="display: inline-block; width: 6px; height: 6px; background: ${accent}; border-radius: 50%; vertical-align: middle;"><span leaf=""><br></span></span>`,
          `<span data-ee-publish-chrome="true" style="display: inline-block; max-width: calc(100% - 14px); white-space: normal; font-size: 11px; font-weight: 700; letter-spacing: 3px; color: ${accent}; vertical-align: middle; margin-left: 8px;">${escapeHtmlAttribute(proseStyle.coverTags)}</span>`,
          `</section>`,
        ] : []),
        `<p data-ee-publish-chrome="true" style="font-size: ${Math.round(metrics.fontSize * NOTE_PROSE_HEADING_SCALE.h1)}px; font-weight: 900; color: #111827; margin: 0; line-height: 1.2; letter-spacing: -0.5px;">${titleHtml}</p>`,
        `</section>`,
        `<section data-ee-cover-footer="true" data-ee-publish-chrome="true" style="${colors ? accentGradient : "background: #f3f4f6;"} height: 8px; font-size: 0; line-height: 0;"><span leaf=""><br></span></section>`,
      ].join("");
    });
  }

  if (proseStyle.showChapterNavigation) {
    const h2ListForToc = Array.from(root.querySelectorAll<HTMLElement>("h2"));
    if (h2ListForToc.length >= 2 && !root.querySelector("[data-ee-toc-cards]")) {
      const toc = document.createElement("section");
      toc.setAttribute("data-ee-publish-chrome", "true");
      toc.setAttribute("data-ee-toc-cards", "true");
      toc.style.cssText = "margin: 0 0 28px;";
      const cardsHtml = h2ListForToc.map((heading, index) => {
        const labels = deriveChapterCardLabels(heading.textContent || "", index);
        const num = labels.num;
        const shortTitle = escapeHtmlAttribute(labels.shortTitle);
        const subTitle = escapeHtmlAttribute(labels.subTitle);
        const isHighlighted = index < h2ListForToc.length - 1 || (h2ListForToc.length === 2 && index === 0);
        const useAccentGradient = isHighlighted && Boolean(colors);
        if (useAccentGradient) {
          return [
            `<section data-ee-toc-card="true" data-ee-publish-chrome="true" style="display: inline-block; vertical-align: top; min-width: 0; width: 146px; max-width: 100%; flex: 0 0 auto; box-sizing: border-box; border: 1px solid transparent; ${accentGradient} border-radius: 12px; padding: 12px; margin: 0;">`,
            `<p data-ee-publish-chrome="true" style="font-size: 9px; line-height: 1.4; font-weight: 700; color: rgba(255,255,255,0.72); letter-spacing: 1px; margin: 0 0 5px;">${num}</p>`,
            `<p data-ee-publish-chrome="true" style="font-size: 13px; font-weight: 800; color: #ffffff; margin: 0 0 3px; line-height: 1.3;">${shortTitle}</p>`,
            `<p data-ee-publish-chrome="true" style="font-size: 10px; color: rgba(255,255,255,0.75); margin: 0; line-height: 1.4; word-break: break-word;">${subTitle}</p>`,
            `</section>`,
          ].join("");
        }
        return [
          `<section data-ee-toc-card="true" data-ee-publish-chrome="true" style="display: inline-block; vertical-align: top; min-width: 0; width: 146px; max-width: 100%; flex: 0 0 auto; box-sizing: border-box; background: ${isHighlighted ? "#f3f4f6" : "#ffffff"}; border: 1px solid #e5e7eb; border-radius: 12px; padding: 12px; margin: 0;">`,
          `<p data-ee-publish-chrome="true" style="font-size: 9px; line-height: 1.4; font-weight: 700; color: #6b7280; letter-spacing: 1px; margin: 0 0 5px;">${num}</p>`,
          `<p data-ee-publish-chrome="true" style="font-size: 13px; font-weight: 800; color: #111827; margin: 0 0 3px; line-height: 1.3;">${shortTitle}</p>`,
          `<p data-ee-publish-chrome="true" style="font-size: 10px; color: #6b7280; margin: 0; line-height: 1.4; word-break: break-word;">${subTitle}</p>`,
          `</section>`,
        ].join("");
      }).join("");
      toc.innerHTML = [
        `<section data-ee-publish-chrome="true" style="margin-bottom: 10px;">`,
        `<p data-ee-publish-chrome="true" style="font-size: 10px; color: #9ca3af; margin: 0; text-transform: uppercase; letter-spacing: 2px; font-weight: 600;">${h2ListForToc.length} PARTS · 全文导览</p>`,
        `</section>`,
        `<section data-ee-publish-chrome="true" style="display: flex; flex-wrap: wrap; justify-content: flex-start; gap: 8px; width: 100%; align-items: stretch; font-size: 0;">${cardsHtml}</section>`,
      ].join("");
      h2ListForToc[0].parentElement?.insertBefore(toc, h2ListForToc[0]);
    }
  }

  if (proseStyle.headingStyle === "numbered") {
    const h2List = Array.from(root.querySelectorAll<HTMLElement>("h2"));
    h2List.forEach((heading) => {
      const prev = heading.previousElementSibling;
      if (prev && prev.tagName === "HR") {
        prev.remove();
      }
    });

    h2List.forEach((heading, index) => {
      if (heading.querySelector("[data-ee-heading-number]")) return;
      const num = String(index + 1).padStart(2, "0");
      const isLast = h2List.length > 1 && index === h2List.length - 1;
      const partLabel = isLast ? "LAST" : "PART";
      const subLabel = isLast ? "SUMMARY" : `SECTION ${num}`;
      const titleHtml = heading.innerHTML;
      heading.innerHTML = [
        `<section data-ee-publish-chrome="true" data-ee-heading-number="true" style="display: inline-block; vertical-align: middle; text-align: center; width: 52px;">`,
        `<p data-ee-publish-chrome="true" style="margin: 0; font-size: 28px; font-weight: 900; color: ${accent}; line-height: 1; letter-spacing: -2px;">${num}</p>`,
        `<p data-ee-publish-chrome="true" style="margin: 2px 0 0; font-size: 8px; font-weight: 700; color: #d1d5db; letter-spacing: 2px; line-height: 1;">${partLabel}</p>`,
        `</section>`,
        `<span data-ee-publish-chrome="true" style="display: inline-block; width: 1px; height: 36px; background: #e5e7eb; vertical-align: middle; margin: 0 16px;"><span leaf=""><br></span></span>`,
        `<section data-ee-publish-chrome="true" style="display: inline-block; vertical-align: middle; max-width: calc(100% - 86px);">`,
        `<p data-ee-publish-chrome="true" style="margin: 0; font-size: ${Math.round(metrics.fontSize * NOTE_PROSE_HEADING_SCALE.h2)}px; font-weight: 900; color: #111827; letter-spacing: 0.3px; line-height: 1.3;">${titleHtml}</p>`,
        `<p data-ee-publish-chrome="true" style="margin: 3px 0 0; font-size: 11px; font-weight: 600; color: #9ca3af; letter-spacing: 1px; line-height: 1.3;">${subLabel}</p>`,
        `</section>`,
      ].join("");
    });
  }
};
