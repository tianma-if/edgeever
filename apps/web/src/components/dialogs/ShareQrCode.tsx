import { ChevronDown, Download, QrCode } from "lucide-react";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { canvasToPngBlob, downloadBlob } from "@/lib/infographic-image-export";

// Large enough for print, with the standard four-module quiet zone around it.
const QR_DOWNLOAD_SIZE = 1024;
const QR_DOWNLOAD_MARGIN = 4;

export const shareQrCodePngBlob = (source: HTMLCanvasElement) => {
  // QRCodeCanvas scales its backing store by devicePixelRatio. Export physical
  // pixels at a fixed size regardless of screen density or browser zoom.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = QR_DOWNLOAD_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.imageSmoothingEnabled = false;
  context.drawImage(source, 0, 0, QR_DOWNLOAD_SIZE, QR_DOWNLOAD_SIZE);
  return canvasToPngBlob(canvas);
};

/** File name from the last path segment of the link: the custom address or the token. */
export const shareQrCodeFileName = (url: string, extension: "png" | "svg") => {
  let segment = "";
  try {
    segment = new URL(url).pathname.split("/").filter(Boolean).at(-1) ?? "";
  } catch {
    // Keep the generic name for a value that is not a URL.
  }
  const safe = segment.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
  return `edgeever-share-qr${safe ? `-${safe}` : ""}.${extension}`;
};

/**
 * Scannable share link for opening a share on another device. Callers render it
 * only for links without a password, so the code never stands in for one.
 */
export const ShareQrCode = ({ url, hint, embedded = false }: { url: string; hint: string; embedded?: boolean }) => {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const downloadPng = async () => {
    if (!canvasRef.current) return;
    downloadBlob(await shareQrCodePngBlob(canvasRef.current), shareQrCodeFileName(url, "png"));
  };

  const downloadSvg = () => {
    if (!svgRef.current) return;
    const markup = new XMLSerializer().serializeToString(svgRef.current);
    downloadBlob(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }), shareQrCodeFileName(url, "svg"));
  };

  if (embedded) {
    return (
      <figure className="esm-qr-setting-body">
        <span className="esm-qr-code">
          <QRCodeSVG
            value={url}
            size={148}
            level="M"
            marginSize={0}
            bgColor="#ffffff"
            fgColor="#000000"
            role="img"
            aria-label={t("sharing.qrCodeLabel")}
          />
        </span>
        <div className="esm-qr-copy">
          <span className="esm-qr-download-label">{t("sharing.qrCodeDownloadFormat")}</span>
          <div className="esm-qr-copy-actions">
            <button type="button" className="esm-button" aria-label={t("sharing.qrCodeDownloadPng")} onClick={() => void downloadPng()}>
              <Download className="esm-icon esm-icon-xs" aria-hidden="true" />
              PNG
            </button>
            <button type="button" className="esm-button" aria-label={t("sharing.qrCodeDownloadSvg")} onClick={downloadSvg}>
              <Download className="esm-icon esm-icon-xs" aria-hidden="true" />
              SVG
            </button>
          </div>
        </div>
        <div hidden aria-hidden="true">
          <QRCodeCanvas
            ref={canvasRef}
            value={url}
            size={QR_DOWNLOAD_SIZE}
            level="M"
            marginSize={QR_DOWNLOAD_MARGIN}
            bgColor="#ffffff"
            fgColor="#000000"
          />
          <QRCodeSVG
            ref={svgRef}
            value={url}
            size={QR_DOWNLOAD_SIZE}
            level="M"
            marginSize={QR_DOWNLOAD_MARGIN}
            bgColor="#ffffff"
            fgColor="#000000"
            xmlns="http://www.w3.org/2000/svg"
          />
        </div>
      </figure>
    );
  }

  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-card">
      <Collapsible>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="group flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900/20"
          >
            <span className="flex items-center gap-1.5">
              <QrCode className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              {t("sharing.qrCode")}
            </span>
            <ChevronDown className="h-4 w-4 text-slate-500 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t border-slate-100 px-3.5 py-3">
          <figure className="flex flex-col items-start gap-3.5 sm:flex-row sm:items-center">
            <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-1.5">
              <QRCodeSVG
                value={url}
                size={96}
                level="M"
                marginSize={0}
                bgColor="#ffffff"
                fgColor="#000000"
                role="img"
                aria-label={t("sharing.qrCodeLabel")}
              />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <figcaption className="text-xs leading-5 text-slate-500">{hint}</figcaption>
              <div className="flex flex-wrap gap-1.5">
                <Button variant="outline" size="sm" onClick={() => void downloadPng()}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("sharing.qrCodeDownloadPng")}
                </Button>
                <Button variant="outline" size="sm" onClick={downloadSvg}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("sharing.qrCodeDownloadSvg")}
                </Button>
              </div>
            </div>
          </figure>
          <div hidden aria-hidden="true">
            <QRCodeCanvas
              ref={canvasRef}
              value={url}
              size={QR_DOWNLOAD_SIZE}
              level="M"
              marginSize={QR_DOWNLOAD_MARGIN}
              bgColor="#ffffff"
              fgColor="#000000"
            />
            <QRCodeSVG
              ref={svgRef}
              value={url}
              size={QR_DOWNLOAD_SIZE}
              level="M"
              marginSize={QR_DOWNLOAD_MARGIN}
              bgColor="#ffffff"
              fgColor="#000000"
              xmlns="http://www.w3.org/2000/svg"
            />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
};
