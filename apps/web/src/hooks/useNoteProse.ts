import { useCallback, useEffect, useRef, useState } from "react";
import {
  noteProseMigrationPatch,
  resolveNoteProse,
  type AccountNoteProse,
  type NoteProsePatch,
} from "@edgeever/shared";
import { api } from "@/lib/api";
import {
  DEMO_NOTE_PROSE_CHANGED_EVENT,
  EMPTY_ACCOUNT_NOTE_PROSE,
  readDemoNoteProse,
  readLocalNoteProseMigration,
  writeDemoNoteProse,
} from "@/lib/note-prose-local";

export const useNoteProse = (options?: { demoMode?: boolean }) => {
  const demoMode = options?.demoMode ?? false;
  const [account, setAccount] = useState<AccountNoteProse>(() =>
    demoMode ? readDemoNoteProse() : EMPTY_ACCOUNT_NOTE_PROSE,
  );
  const [ready, setReady] = useState(demoMode);
  const revision = useRef(0);

  useEffect(() => {
    const request = ++revision.current;
    if (demoMode) {
      setAccount(readDemoNoteProse());
      setReady(true);
      const syncLocal = () => setAccount(readDemoNoteProse());
      const onChanged = (event: Event) => {
        const detail = (event as CustomEvent<AccountNoteProse | undefined>).detail;
        if (detail && typeof detail === "object") {
          setAccount(detail);
          return;
        }
        syncLocal();
      };
      window.addEventListener(DEMO_NOTE_PROSE_CHANGED_EVENT, onChanged);
      window.addEventListener("storage", syncLocal);
      return () => {
        window.removeEventListener(DEMO_NOTE_PROSE_CHANGED_EVENT, onChanged);
        window.removeEventListener("storage", syncLocal);
      };
    }

    let cancelled = false;
    setReady(false);
    void (async () => {
      try {
        const loaded = await api.getNoteProse();
        if (cancelled || request !== revision.current) return;
        const patch = noteProseMigrationPatch(loaded, readLocalNoteProseMigration());
        const next = Object.keys(patch).length > 0 ? await api.updateNoteProse(patch) : loaded;
        if (!cancelled && request === revision.current) setAccount(next);
      } catch {
        if (!cancelled && request === revision.current) setAccount(EMPTY_ACCOUNT_NOTE_PROSE);
      } finally {
        if (!cancelled && request === revision.current) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [demoMode]);

  const updateNoteProse = useCallback(async (patch: NoteProsePatch) => {
    const request = ++revision.current;
    if (demoMode) {
      const saved = writeDemoNoteProse(patch);
      if (request === revision.current) setAccount(saved);
      return;
    }
    setAccount((current) => ({
      ...current,
      ...patch,
    }));
    try {
      const saved = await api.updateNoteProse(patch);
      if (request === revision.current) setAccount(saved);
    } catch {
      // Keep the optimistic value. The next successful load replaces it.
    }
  }, [demoMode]);

  return {
    noteProse: resolveNoteProse(account),
    noteProseReady: ready,
    updateNoteProse,
  };
};
