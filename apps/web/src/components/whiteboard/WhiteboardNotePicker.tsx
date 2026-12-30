import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY } from "@excalidraw/excalidraw";
import { resolveMemoLinksWithRepository } from "@/lib/note-link-validation";
import type { EdgeEverRepository } from "@/lib/repository";
import { EditorNoteLinkPicker } from "../editor/EditorNoteLinkPicker";
import type { ExcalidrawApi } from "./whiteboard-scene-helpers";
import { isWhiteboardReferenceTarget, whiteboardNoteCard } from "./whiteboard-note-reference";

export function WhiteboardNotePicker({ sourceId, scope, repository, canvas, onClose }: {
  sourceId: string;
  scope: string;
  repository: EdgeEverRepository;
  canvas: ExcalidrawApi;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, [canvas, repository, sourceId, scope]);
  const results = useQuery({
    queryKey: ["whiteboard-note-search", scope, query],
    queryFn: () => repository.listMemos({ q: query, limit: 20, includeTotal: false }),
  });

  const insert = async (id: string) => {
    if (pending || !isWhiteboardReferenceTarget(id, sourceId)) return;
    const token = ++request.current;
    setPending(id);
    setError(null);
    try {
      const resolved = await resolveMemoLinksWithRepository(repository, [id], { fresh: true });
      if (request.current !== token) return;
      const result = resolved[id];
      if (result?.status !== "valid" || result.memo.id !== id) {
        setError(t(result?.status === "offline" ? "noteLinkPicker.insertFailedOffline" : "noteLinkPicker.insertFailedUnavailable"));
        return;
      }
      const elements = canvas.getSceneElementsIncludingDeleted();
      const state = canvas.getAppState();
      const card = whiteboardNoteCard(result.memo, state, elements, t);
      const added = convertToExcalidrawElements([{ ...card, label: { ...card.label, fontFamily: FONT_FAMILY.Helvetica } }]);
      canvas.setActiveTool({ type: "selection" });
      canvas.updateScene({
        elements: [...elements, ...added],
        appState: { selectedElementIds: { [added[0].id]: true }, selectedGroupIds: {} },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      if (card.y + state.scrollY < 0 || card.y + card.height + state.scrollY > state.height / state.zoom.value) {
        canvas.scrollToContent(added);
      }
      onClose();
    } catch {
      if (request.current === token) setError(t("noteLinkPicker.insertFailedUnavailable"));
    } finally {
      if (request.current === token) setPending(null);
    }
  };

  return (
    <EditorNoteLinkPicker
      query={query}
      isLoading={results.isLoading}
      memos={(results.data?.memos ?? []).filter(memo => isWhiteboardReferenceTarget(memo.id, sourceId))}
      currentMemoId={sourceId}
      validatingMemoId={pending}
      errorMessage={error ?? (results.isError ? t("noteLinkPicker.insertFailedUnavailable") : null)}
      onQueryChange={value => { setError(null); setQuery(value); }}
      onClose={() => { request.current += 1; onClose(); }}
      onInsert={memo => void insert(memo.id)}
    />
  );
}
