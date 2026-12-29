import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiRequestError } from "@/lib/api";
import { exportNotebookMarkdown } from "@/lib/notebook-markdown-export";
import { MarkdownExportMemoryLimitError } from "@/lib/markdown-export-error";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";

export const useNotebookMarkdownExport = (notebookId: string) => {
  const { t } = useTranslation();
  const active = useRef<AbortController | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const close = () => {
    if (saving) return;
    active.current?.abort();
    active.current = null;
    setMessage("");
  };
  useEffect(() => () => active.current?.abort(), [notebookId]);

  const start = async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setMessage(t("workspace.selection.exporting"));
    try {
      const result = await exportNotebookMarkdown(notebookId, controller.signal, (progress) => {
        setMessage(t("workspace.selection.exportProgress", progress));
      }, () => {
        setSaving(true);
        setMessage(t("common.saving"));
      });
      if (controller.signal.aborted) return;
      if (result === "unsupported") setMessage(t("workspace.selection.exportUpgrade"));
      else setMessage(result === "empty" ? t("workspace.selection.exportEmpty") : "");
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiRequestError && error.code === "backup_source_changed") setMessage(t("workspace.selection.exportChanged"));
      else if (error instanceof MarkdownExportMemoryLimitError) setMessage(t("workspace.selection.exportBufferLimit"));
      else setMessage(t("workspace.selection.notebookExportError"));
    } finally {
      if (active.current === controller) {
        active.current = null;
        setSaving(false);
      }
    }
  };

  const dialog = message && (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-sm" showCloseButton={false}>
        <DialogTitle>{t("editor.exportMarkdown")}</DialogTitle>
        <DialogDescription aria-live="polite">{message}</DialogDescription>
        {!saving && <Button className="justify-self-end" variant="outline" onClick={close}>
          {active.current ? t("common.cancel") : t("common.close")}
        </Button>}
      </DialogContent>
    </Dialog>
  );
  return { start, dialog };
};
