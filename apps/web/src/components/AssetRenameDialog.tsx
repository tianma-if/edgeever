import { useTranslation } from "react-i18next";
import type { ResourceListItem } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export const AssetRenameDialog = ({
  resource,
  filename,
  pending,
  error,
  onFilenameChange,
  onClose,
  onSubmit,
}: {
  resource: ResourceListItem | null;
  filename: string;
  pending: boolean;
  error: string | null;
  onFilenameChange: (filename: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <Dialog open={Boolean(resource)} onOpenChange={(open) => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-w-md overflow-hidden rounded-lg border border-slate-200 bg-card p-0 shadow-lg">
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!pending && filename.trim()) onSubmit();
        }}>
          <DialogHeader className="flex flex-row items-start justify-between gap-3 border-b border-slate-200 px-5 py-5 text-left">
            <div className="min-w-0">
              <DialogTitle className="font-semibold text-slate-950">{t("assets.renameTitle")}</DialogTitle>
              <DialogDescription className="mt-1 text-xs leading-5 text-slate-500">
                {t("assets.renameDescription")}
              </DialogDescription>
            </div>
          </DialogHeader>
          <div className="grid gap-2 px-5 py-5">
            <label className="grid gap-2 text-xs font-semibold text-slate-500">
              {t("assets.filenameLabel")}
              <Input
                autoFocus
                className="h-11 text-base focus-visible:border-slate-400 focus-visible:ring-slate-900/10"
                value={filename}
                maxLength={160}
                disabled={pending}
                onChange={(event) => onFilenameChange(event.target.value)}
              />
            </label>
            {error ? <p className="text-xs leading-5 text-rose-600" role="alert">{error}</p> : null}
          </div>
          <DialogFooter className="flex flex-col-reverse gap-2 border-t border-slate-50 bg-slate-50/50 px-5 py-4 sm:flex-row sm:justify-end">
            <Button className="justify-center" type="button" variant="outline" disabled={pending} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button className="justify-center" type="submit" variant="solid" disabled={pending || !filename.trim()}>
              {pending ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
