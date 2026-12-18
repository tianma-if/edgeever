import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";

const ImageViewer = lazy(() => import("./editor/ImageViewer").then((module) => ({ default: module.ImageViewer })));

export type DiagramImage = { src: string; alt: string };

export const DiagramImagePreview = ({ image, onClose }: { image: DiagramImage; onClose: () => void }) => {
  const { t } = useTranslation();
  return (
    <Suspense fallback={null}>
      <ImageViewer
        open
        src={image.src}
        alt={image.alt}
        closeLabel={t("editor.closeImagePreview")}
        viewerLabel={t("editor.imageViewer")}
        zoomInLabel={t("editor.imageZoomIn")}
        zoomOutLabel={t("editor.imageZoomOut")}
        onClose={onClose}
      />
    </Suspense>
  );
};
