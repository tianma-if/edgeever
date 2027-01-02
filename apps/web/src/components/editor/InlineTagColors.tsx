import { useEffect, useState } from "react";
import { Anchor } from "@radix-ui/react-popover";
import { useTranslation } from "react-i18next";
import type { Editor } from "@tiptap/react";
import { NotebookColorPicker } from "../NotebookColorPicker";
import { Popover, PopoverContent } from "../ui/popover";
import { Button } from "../ui/button";
import { createInlineTagPlugin, inlineTagKey, readTagColors, saveTagColor, tagColorKey } from "./inline-tags";

const preferenceChanged = "edgeever:inline-tag-color-changed";

type Target = { tag: string; element: HTMLElement };

export function InlineTagColors({ editor, scope }: { editor: Editor; scope: string }) {
  const { t } = useTranslation();
  const [target, setTarget] = useState<Target | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (editor.isDestroyed) return;
    let colors = readTagColors(scope);
    editor.registerPlugin(createInlineTagPlugin(() => colors));
    const dom = editor.view.dom;
    const close = () => setTarget(null);
    const click = (event: MouseEvent) => {
      if (!scope || !editor.isEditable || !editor.state.selection.empty || event.detail > 1) return;
      const element = event.target instanceof Element && event.target.closest<HTMLElement>(".edgeever-inline-tag");
      if (element && element.dataset.inlineTag) {
        setFailed(false);
        setTarget({ element, tag: element.dataset.inlineTag });
      }
    };
    const refresh = (event: Event) => {
      const key = event instanceof StorageEvent ? event.key : (event as CustomEvent<string>).detail;
      if (key !== null && key !== tagColorKey(scope)) return;
      close();
      colors = readTagColors(scope);
      editor.view.dispatch(editor.state.tr.setMeta(inlineTagKey, true).setMeta("addToHistory", false));
    };
    dom.addEventListener("click", click);
    dom.addEventListener("keydown", close);
    editor.on("update", close);
    window.addEventListener("storage", refresh);
    window.addEventListener(preferenceChanged, refresh);
    return () => {
      dom.removeEventListener("click", click);
      dom.removeEventListener("keydown", close);
      editor.off("update", close);
      window.removeEventListener("storage", refresh);
      window.removeEventListener(preferenceChanged, refresh);
      if (!editor.isDestroyed) editor.unregisterPlugin(inlineTagKey);
    };
  }, [editor, scope]);

  if (!target) return null;
  const { tag, element } = target;
  const apply = (color: string) => {
    if (!saveTagColor(scope, tag, color)) return setFailed(true);
    window.dispatchEvent(new CustomEvent(preferenceChanged, { detail: tagColorKey(scope) }));
  };
  const label = t("editor.inlineTagColor");
  return (
    <Popover open onOpenChange={open => { if (!open) setTarget(null); }}>
      <Anchor virtualRef={{ current: element }} />
      <PopoverContent
        className="grid gap-2 p-3 text-xs"
        aria-label={label}
        onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()}
      >
        <span className="max-w-56 truncate font-medium">#{tag}</span>
        <span className="text-muted-foreground">{label}</span>
        <NotebookColorPicker label={label} value={readTagColors(scope).get(tag) ?? ""} fallback="#2563eb" onChange={apply} />
        <Button size="sm" variant="ghost" onClick={() => apply("")}>{t("notebookAppearance.reset")}</Button>
        {failed && <span role="alert">{t("notebookAppearance.saveError")}</span>}
      </PopoverContent>
    </Popover>
  );
}
