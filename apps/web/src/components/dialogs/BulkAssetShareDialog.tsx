import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, LoaderCircle, Share2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { EdgeEverRepository } from "@/lib/repository";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { copyTextToClipboard } from "@/lib/clipboard";
import { getPublicAssetShareUrl } from "./AssetShareDialog";

export type BulkAssetShareTarget = {
  key: string;
  name: string;
  resourceId?: string;
  folderId?: string;
};

type PreparedShare = {
  key: string;
  name: string;
  url: string;
  password?: string;
};

type AssetShareRepository = Pick<
  EdgeEverRepository,
  "createAssetShare" | "getAssetShare"
>;

export const BulkAssetShareDialog = ({
  repository,
  targets,
  onOpenChange,
}: {
  repository: AssetShareRepository;
  targets: BulkAssetShareTarget[];
  onOpenChange: (open: boolean) => void;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const createMutation = useMutation({
    mutationFn: async () => {
      const prepared: PreparedShare[] = [];
      for (const target of targets) {
        let share = (await repository.createAssetShare(target.resourceId
          ? { resourceId: target.resourceId }
          : { folderId: target.folderId })).share;
        if (share.passwordProtected) {
          share = (await repository.getAssetShare(share.id)).share;
        }
        prepared.push({
          key: target.key,
          name: target.name,
          url: getPublicAssetShareUrl(share),
          ...(share.passwordProtected && share.password ? { password: share.password } : {}),
        });
      }
      return prepared;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["asset-shares"] });
    },
  });

  const prepared = createMutation.data ?? [];
  const copyAll = async () => {
    if (prepared.length === 0) return;
    const copied = await copyTextToClipboard(prepared.map((item) => (
      item.password ? `${item.url} ${t("sharing.passwordPrefix")}${item.password}` : item.url
    )).join("\n"));
    setCopyState(copied ? "copied" : "error");
    if (copied) window.setTimeout(() => setCopyState("idle"), 2500);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onOpenChange(false); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="h-5 w-5 text-slate-700" />
            {t("assets.share.batchTitle")}
          </DialogTitle>
          <DialogDescription>{t("assets.share.batchDescription")}</DialogDescription>
        </DialogHeader>

        {prepared.length > 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600" role="status">
              {t("assets.share.batchReady", { count: prepared.length })}
            </p>
            <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {prepared.map((item) => (
                <div key={item.key} className="space-y-1.5 px-3 py-2.5">
                  <p className="truncate text-xs font-medium text-slate-700">{item.name}</p>
                  <Input value={item.url} readOnly aria-label={item.name} className="h-8 font-mono text-[11px]" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-xs leading-5 text-slate-500">{t("assets.share.batchDescription")}</p>
        )}

        {createMutation.error ? (
          <p className="text-xs leading-5 text-rose-600" role="alert">
            {createMutation.error instanceof Error ? createMutation.error.message : t("sharing.error")}
          </p>
        ) : null}

        <DialogFooter>
          {prepared.length > 0 ? (
            <Button
              variant={copyState === "copied" ? "solid" : copyState === "error" ? "danger" : "outline"}
              onClick={() => void copyAll()}
            >
              {copyState === "copied" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {t(copyState === "copied"
                ? "sharing.copied"
                : copyState === "error"
                  ? "sharing.copyFailed"
                  : "assets.share.batchCopyAll")}
            </Button>
          ) : (
            <Button variant="solid" disabled={createMutation.isPending || targets.length === 0} onClick={() => createMutation.mutate()}>
              {createMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
              {t("assets.share.create")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
