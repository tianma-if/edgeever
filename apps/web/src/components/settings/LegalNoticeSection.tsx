import {
  EDGEEVER_COPYRIGHT_NOTICE,
  EDGEEVER_LICENSE_SPDX,
  EDGEEVER_LICENSE_URL,
  EDGEEVER_SOURCE_URL,
  getEdgeEverTrademarkUrl,
} from "@edgeever/shared/legal-notice";
import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export const LegalNoticeSection = () => {
  const { t, i18n } = useTranslation();
  const trademarkUrl = getEdgeEverTrademarkUrl(i18n.resolvedLanguage || i18n.language);

  return (
    <footer className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-1 pt-1 text-[11px] leading-4 text-slate-400">
      <span>{EDGEEVER_COPYRIGHT_NOTICE}</span>
      <span aria-hidden="true">·</span>
      <Dialog>
        <DialogTrigger asChild>
          <button
            type="button"
            className="rounded-sm transition-colors hover:text-slate-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            {EDGEEVER_LICENSE_SPDX}
          </button>
        </DialogTrigger>
        <DialogContent className="max-w-md gap-3.5 p-5">
          <DialogHeader className="text-left">
            <DialogTitle className="text-sm font-semibold text-slate-900">{t("legal.title")}</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {EDGEEVER_COPYRIGHT_NOTICE}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 text-xs leading-5 text-slate-600">
            <p>{t("legal.summary")}</p>
            <p className="text-slate-500">{t("legal.networkSourceOffer")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 pt-3 text-xs">
            <a
              href={EDGEEVER_LICENSE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              {t("legal.viewLicense")}
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
            <a
              href={EDGEEVER_SOURCE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              {t("legal.sourceCode")}
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
            <a
              href={trademarkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              {t("legal.trademarkPolicy")}
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </DialogContent>
      </Dialog>
      <span aria-hidden="true">·</span>
      <a
        href={EDGEEVER_SOURCE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-sm transition-colors hover:text-slate-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
      >
        {t("legal.sourceCode")}
      </a>
    </footer>
  );
};
