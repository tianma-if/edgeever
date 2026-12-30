import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { buildHtmlNotePreview } from "@edgeever/shared/note-import/html-preview";

export function HtmlNotePreview({ source }: { source: string }) {
  const { t } = useTranslation();
  const html = useMemo(() => buildHtmlNotePreview(source), [source]);
  return (
    <iframe
      contentEditable={false}
      loading="lazy"
      sandbox=""
      referrerPolicy="no-referrer"
      aria-label={t("noteImport.htmlPreview")}
      srcDoc={html}
      className="block h-[min(72vh,52rem)] w-full border-0 bg-white"
    />
  );
}
