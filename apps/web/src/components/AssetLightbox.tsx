import type { HTMLAttributes, KeyboardEvent } from "react";
import Lightbox, { type LightboxExternalProps } from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import Thumbnails from "yet-another-react-lightbox/plugins/thumbnails";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/thumbnails.css";
import {
  blockRestrictedPreviewAction,
  isEditablePreviewControl,
  isRestrictedPreviewShortcut,
} from "@/lib/preview-action-guard";

type AssetLightboxProps = LightboxExternalProps & {
  locked?: boolean;
};

export const AssetLightbox = ({ locked = false, portal, plugins = [Zoom, Thumbnails], ...props }: AssetLightboxProps) => {
  const baseContainer = portal?.container;
  const lockedContainer = locked ? {
    ...baseContainer,
    style: {
      ...baseContainer?.style,
      userSelect: "none",
      WebkitUserSelect: "none",
    },
    onCopyCapture: blockRestrictedPreviewAction,
    onCutCapture: blockRestrictedPreviewAction,
    onContextMenuCapture: blockRestrictedPreviewAction,
    onDragStartCapture: blockRestrictedPreviewAction,
    onKeyDownCapture: (event: KeyboardEvent<HTMLDivElement>) => {
      if (isEditablePreviewControl(event.target) || !isRestrictedPreviewShortcut(event)) return;
      blockRestrictedPreviewAction(event);
    },
  } satisfies HTMLAttributes<HTMLDivElement> : undefined;

  const nextPortal = locked ? { ...portal, container: lockedContainer } : portal;

  return (
    <Lightbox
      {...props}
      {...(nextPortal ? { portal: nextPortal } : {})}
      plugins={plugins}
    />
  );
};
