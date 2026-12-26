import { useTranslation } from "react-i18next";
import type { ResourceListItem } from "@edgeever/shared";
import { Download, ExternalLink, Loader2, PencilLine, TextCursorInput, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";

export const AssetItemActions = ({
  resource,
  variant,
  canRename,
  canEditText,
  downloadInProgress,
  downloading,
  onEdit,
  onDownload,
  onRename,
  onDelete,
}: {
  resource: ResourceListItem;
  variant: "grid" | "list";
  canRename: boolean;
  canEditText: boolean;
  downloadInProgress: boolean;
  downloading: boolean;
  onEdit: () => void;
  onDownload: () => void;
  onRename: () => void;
  onDelete: () => void;
}) => {
  const { t } = useTranslation();
  const filename = resource.filename || resource.id;
  const iconClass = variant === "grid"
    ? "h-8 w-8 text-slate-500"
    : "h-8 w-8 text-slate-400 hover:text-slate-800";
  const wrapperClass = variant === "grid"
    ? "edgeever-reveal-on-touch absolute right-2 top-2 z-10 flex items-center gap-0.5 rounded-md bg-card/90 p-0.5 opacity-0 shadow-sm transition-opacity focus-within:opacity-100 group-hover:opacity-100"
    : "edgeever-reveal-on-touch flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100";

  return (
    <div className={wrapperClass}>
      {canRename ? (
        <ButtonTooltip title={t("assets.renameAria", { filename })}>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t("assets.renameAria", { filename })}
            className={iconClass}
            onClick={onRename}
          >
            <TextCursorInput className="h-4 w-4" />
          </Button>
        </ButtonTooltip>
      ) : (
        <ButtonTooltip title={t("assets.renameRequiresSync")}>
          <span className="inline-flex" tabIndex={0}>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={t("assets.renameRequiresSync")}
              disabled
              className={iconClass}
            >
              <TextCursorInput className="h-4 w-4" />
            </Button>
          </span>
        </ButtonTooltip>
      )}
      {canEditText ? (
        <ButtonTooltip title={t("assets.editText", { filename })}>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t("assets.editText", { filename })}
            className={iconClass}
            onClick={onEdit}
          >
            <PencilLine className="h-4 w-4" />
          </Button>
        </ButtonTooltip>
      ) : null}
      <ButtonTooltip title={t("assets.downloadFile")}>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={t("assets.downloadAria", { filename })}
          disabled={downloadInProgress}
          className={iconClass}
          onClick={onDownload}
        >
          {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        </Button>
      </ButtonTooltip>
      {variant === "list" ? (
        <ButtonTooltip title={t("assets.openInNewWindow")}>
          <a
            href={resource.url}
            target="_blank"
            rel="noreferrer"
            aria-label={t("assets.openInNewWindow")}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-800"
          >
            <ExternalLink className="h-4 w-4" />
          </a>
        </ButtonTooltip>
      ) : null}
      <ButtonTooltip title={t("assets.deleteAria", { filename })}>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={t("assets.deleteAria", { filename })}
          className={`${iconClass} hover:bg-rose-50 hover:text-rose-600`}
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </ButtonTooltip>
    </div>
  );
};
