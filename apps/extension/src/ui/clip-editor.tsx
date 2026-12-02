import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { listNotebooks, updateClip, type ExtensionSettings, type Notebook, type SavedClip } from "../extension";
import { t } from "../i18n";
import { Button, Input, Status, type Feedback } from "./primitives";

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
  return <form onSubmit={save} className="mt-4 border-t pt-3">
    <fieldset disabled={busy} className="space-y-3">
      <label className="block text-sm">{t("clipNotebook")}
        <select className="mt-1 h-9 w-full rounded-md border bg-white px-2" value={notebookId}
          disabled={!notebooks.length} onChange={event => setNotebookId(event.target.value)}>
          {notebooks.map(book => <option key={book.id} value={book.id}>{book.name}</option>)}
        </select>
      </label>
      <label className="block text-sm">{t("clipTags")}
        <Input value={draft} placeholder={t("addClipTag")} onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault(); setTags(withDraft()); setDraft("");
            }
          }} />
      </label>
      <div className="flex flex-wrap gap-1">{tags.map(tag =>
        <button key={tag} type="button" className="flex items-center gap-1 rounded border px-2 py-1 text-xs"
          aria-label={t("removeClipTag", tag)} onClick={() => setTags(tags.filter(value => value !== tag))}>
          {tag}<X className="size-3" aria-hidden="true" />
        </button>)}</div>
      <Button type="submit" disabled={busy || (notebookId === saved.notebookId && JSON.stringify(withDraft()) === JSON.stringify(saved.tags))}>{t("applyClipChanges")}</Button>
    </fieldset>
    <Status id="clip-edit-status" {...feedback} busy={busy} />
  </form>;
}
