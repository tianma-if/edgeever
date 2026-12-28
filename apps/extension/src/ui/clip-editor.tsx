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
  return <form onSubmit={save} className="px-3.5 py-3">
    <fieldset disabled={busy} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2.5">
      <label htmlFor="clip-notebook" className="text-xs font-medium text-muted-foreground">{t("clipNotebook")}</label>
      <div className="relative">
        <select id="clip-notebook" className="h-8 w-full appearance-none rounded-md border border-border bg-card ps-2.5 pe-7 text-[13px] text-foreground transition-colors focus:border-ring/60 focus:outline-none"
          value={notebookId} disabled={!notebooks.length} onChange={event => setNotebookId(event.target.value)}>
          {notebooks.map(book => <option key={book.id} value={book.id}>{book.name}</option>)}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-2 top-2.5 size-3.5 text-muted-foreground" />
      </div>
      <label htmlFor="clip-tag" className="text-xs font-medium text-muted-foreground">{t("clipTags")}</label>
      <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-border bg-card px-2 py-1 transition-colors focus-within:border-ring/60">
        {tags.map(tag => <button key={tag} type="button"
          className="flex max-w-full items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11.5px] text-foreground transition-colors hover:bg-accent"
          aria-label={t("removeClipTag", tag)} onClick={() => setTags(tags.filter(value => value !== tag))}>
          <span className="truncate">{tag}</span><X className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>)}
        <input id="clip-tag" className="min-w-14 flex-1 basis-14 bg-transparent px-1 py-0.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground/80"
          value={draft} placeholder={t("addClipTag")} onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault(); setTags(withDraft()); setDraft("");
            }
          }} />
      </div>
      <div className="col-span-2 flex items-center justify-end gap-2 pt-0.5">
        <Status id="clip-edit-status" {...feedback} busy={busy} className="mt-0 me-auto" />
        <Button type="submit" size="sm" className="h-8 rounded-md border-primary bg-primary px-3.5 text-xs text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground disabled:border-transparent disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
          disabled={busy || (notebookId === saved.notebookId && JSON.stringify(withDraft()) === JSON.stringify(saved.tags))}>{t("applyClipChanges")}</Button>
      </div>
    </fieldset>
  </form>;
}
