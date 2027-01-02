import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TiptapDoc } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { DeferredToolLoading } from "@/components/DeferredToolLoading";
import { formatShortcutBinding, type ShortcutBinding } from "@/lib/app-helpers";
import { useBrowserBackLayer } from "@/lib/app-hooks";
import { lazyWithRetry } from "@/lib/lazy-with-retry";
import { PreviewPortalContext } from "@/lib/preview-portal";
import { IconTooltip } from "./EditorPaneChrome";
import type { ReaderDocumentProps } from "./ReaderDocument";

const ReaderDocument = lazyWithRetry(() => import("./ReaderDocument"));

type Props = Omit<ReaderDocumentProps, "content" | "onClose"> & {
  getContent: () => TiptapDoc | null;
  toggleToken: number;
  shortcut: ShortcutBinding;
  shortcutBlocked: boolean;
};

export function ReaderModeButton({ getContent, toggleToken, shortcut, shortcutBlocked, ...props }: Props) {
  const { t } = useTranslation();
  const [content, setContent] = useState<TiptapDoc | null>(null);
  const [open, setOpen] = useState(false);
  const [previewRoot, setPreviewRoot] = useState<HTMLDivElement | null>(null);
  const close = () => setOpen(false);
  useBrowserBackLayer(open, close);

  const handledToggle = useRef(toggleToken);
  const changeOpen = useCallback((next: boolean) => {
    if (next) {
      const snapshot = getContent();
      if (!snapshot) return;
      setContent(snapshot);
    }
    setOpen(next);
  }, [getContent]);

  useEffect(() => {
    if (handledToggle.current === toggleToken) return;
    handledToggle.current = toggleToken;
    if (!shortcutBlocked && !previewRoot?.hasChildNodes()) changeOpen(!open);
  }, [changeOpen, open, previewRoot, shortcutBlocked, toggleToken]);

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <IconTooltip label={`${t("editor.readerMode")} (${formatShortcutBinding(shortcut)})`}>
        <Dialog.Trigger asChild>
          <Button type="button" size="icon" variant="ghost" className="size-8 text-slate-500" aria-label={t("editor.readerMode")}>
            <BookOpen className="size-4" />
          </Button>
        </Dialog.Trigger>
      </IconTooltip>
      <Dialog.Portal>
        <Dialog.Content
          data-note-reader=""
          aria-describedby={undefined}
          className="fixed inset-0 z-50 bg-card text-foreground outline-none motion-safe:duration-150 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={() => setContent(null)}
          onEscapeKeyDown={(event) => {
            // A full-screen viewer must receive Escape before its owning dialog.
            if (previewRoot?.hasChildNodes()) event.preventDefault();
          }}
        >
          <Dialog.Title className="sr-only">{t("editor.readerMode")}</Dialog.Title>
          <PreviewPortalContext.Provider value={previewRoot}>
            <Suspense fallback={<DeferredToolLoading />}>
              {content && <ReaderDocument {...props} content={content} onClose={close} />}
            </Suspense>
          </PreviewPortalContext.Provider>
          <div ref={setPreviewRoot} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
