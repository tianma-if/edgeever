import { useEffect, useState, type FormEvent } from "react";
import { ChevronDown, X } from "lucide-react";
import { listNotebooks, updateClip, type ExtensionSettings, type Notebook, type SavedClip } from "../extension";
import { t } from "../i18n";
import { Button, Status, type Feedback } from "./primitives";

export function ClipEditor({ clip, settings }: { clip: SavedClip; settings: ExtensionSettings }) {
  const [saved, setSaved] = useState(clip);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [notebookId, setNotebookId] = useState(clip.notebookId);
  const [tags, setTags] = useState(clip.tags);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({ message: "" });
  useEffect(() => {
    let active = true;
    void listNotebooks(settings).then(result => { if (active) setNotebooks(result.notebooks); })
      .catch(error => { if (active) setFeedback({ message: error.message, kind: "error" }); });
    return () => { active = false; };
  }, [settings]);

  const withDraft = () => {
    const tag = draft.trim();
    return tag && !tags.includes(tag) ? [...tags, tag] : tags;
  };
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFeedback({ message: "" });
    try {
      const { memo } = await updateClip(settings, saved, notebookId, withDraft());
      setSaved({ ...clip, notebookId: memo.notebookId, tags: memo.tags });
      setNotebookId(memo.notebookId);
      setTags(memo.tags);
      setDraft("");
      setFeedback({ message: t("clipUpdated"), kind: "success" });
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : t("saveFailed"), kind: "error" });
    } finally { setBusy(false); }
  }
  return <form onSubmit={save} className="mt-4">
    <fieldset disabled={busy} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-3">
      <label htmlFor="clip-notebook" className="text-xs font-medium text-muted-foreground">{t("clipNotebook")}</label>
      <div className="relative">
        <select id="clip-notebook" className="h-9 w-full appearance-none rounded-lg border border-border bg-card ps-3 pe-8 text-sm"
          value={notebookId} disabled={!notebooks.length} onChange={event => setNotebookId(event.target.value)}>
          {notebooks.map(book => <option key={book.id} value={book.id}>{book.name}</option>)}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-2.5 top-3 size-3.5 text-muted-foreground" />
      </div>
      <label htmlFor="clip-tag" className="text-xs font-medium text-muted-foreground">{t("clipTags")}</label>
      <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-lg border border-border px-2 py-1 focus-within:border-neutral-500">
        {tags.map(tag => <button key={tag} type="button"
          className="flex max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-1 text-xs hover:bg-neutral-200"
          aria-label={t("removeClipTag", tag)} onClick={() => setTags(tags.filter(value => value !== tag))}>
          <span className="truncate">{tag}</span><X className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>)}
        <input id="clip-tag" className="min-w-16 flex-1 basis-16 bg-transparent px-1 py-1 text-sm outline-none placeholder:text-neutral-500"
          value={draft} placeholder={t("addClipTag")} onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault(); setTags(withDraft()); setDraft("");
            }
          }} />
      </div>
      <div className="col-span-2 flex items-center justify-end gap-2">
        <Status id="clip-edit-status" {...feedback} busy={busy} />
        <Button type="submit" size="sm" className="rounded-lg border-neutral-900 bg-neutral-900 px-4 text-white hover:bg-neutral-800 hover:text-white disabled:border-transparent disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
          disabled={busy || (notebookId === saved.notebookId && JSON.stringify(withDraft()) === JSON.stringify(saved.tags))}>{t("applyClipChanges")}</Button>
      </div>
    </fieldset>
  </form>;
}
