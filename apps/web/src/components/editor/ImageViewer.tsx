import { useContext } from "react";
import { PreviewPortalContext } from "@/lib/preview-portal";
import Lightbox from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import "yet-another-react-lightbox/styles.css";

export type ImageViewerSlide = {
  alt?: string;
  src: string;
};

type ImageViewerProps = {
  alt: string;
  closeLabel: string;
  initialIndex?: number;
  open: boolean;
  slides?: readonly ImageViewerSlide[];
  src: string;
  viewerLabel: string;
  zoomInLabel: string;
  zoomOutLabel: string;
  onClose: () => void;
};

export const ImageViewer = ({
  alt,
  closeLabel,
  initialIndex = 0,
  open,
  slides,
  src,
  viewerLabel,
  zoomInLabel,
  zoomOutLabel,
  onClose,
}: ImageViewerProps) => {
  const portalRoot = useContext(PreviewPortalContext);
  const resolvedSlides = (slides?.length ? slides : src ? [{ src, alt }] : []).map((slide) => ({
    src: slide.src,
    alt: slide.alt || viewerLabel,
    imageFit: "contain" as const,
  }));
  if (!open || resolvedSlides.length === 0) return null;

  const hasMultiple = resolvedSlides.length > 1;
  const safeIndex = Math.max(0, Math.min(resolvedSlides.length - 1, initialIndex));

  return (
    <Lightbox
      open
      close={onClose}
      portal={{ root: portalRoot }}
      index={safeIndex}
      slides={resolvedSlides}
      plugins={[Zoom]}
      labels={{
        Close: closeLabel,
        "Photo gallery": viewerLabel,
        "Zoom in": zoomInLabel,
        "Zoom out": zoomOutLabel,
      }}
      toolbar={{ buttons: ["zoom", "close"] }}
      carousel={{ finite: !hasMultiple, padding: 24, imageFit: "contain" }}
      controller={{
        closeOnBackdropClick: true,
        closeOnPullDown: false,
        closeOnPullUp: false,
        disableSwipeNavigation: !hasMultiple,
      }}
      zoom={{
        maxZoomPixelRatio: 6,
        zoomInMultiplier: 1.5,
        keyboardMoveDistance: 80,
        pinchZoomV4: true,
        scrollToZoom: true,
      }}
      animation={{ fade: 160, zoom: 180 }}
      render={hasMultiple ? undefined : {
        buttonPrev: () => null,
        buttonNext: () => null,
      }}
    />
  );
};
