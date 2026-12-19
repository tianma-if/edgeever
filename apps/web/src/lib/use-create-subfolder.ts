import { useCallback, useState } from "react";
import type { ResourceFolderTreeItem } from "@edgeever/shared";

type CreateSubfolderInput = { parentId: string; name: string };

export type CreateSubfolderController = {
  creating: boolean;
  name: string;
  busy: boolean;
  error: string | null;
  setName: (name: string) => void;
  open: () => void;
  cancel: () => void;
  reset: () => void;
  submit: () => Promise<void>;
};

export const findRootResourceFolderId = (folders: readonly ResourceFolderTreeItem[]): string | null => (
  folders.find((folder) => folder.parentId === null)?.id ?? null
);

/**
 * Shared state machine for the inline "create a subfolder under the selected folder" flow.
 * Surfaces keep their own markup, labels and error copy; only the create/select/error cycle
 * lives here so the asset move dialog and the share transfer dialog cannot drift apart.
 */
export const useCreateSubfolder = ({
  parentId,
  onCreate,
  onCreated,
  formatError = (error: unknown) => (error instanceof Error ? error.message : null),
}: {
  parentId: string | null;
  onCreate: (input: CreateSubfolderInput) => Promise<string>;
  onCreated?: (folderId: string) => void;
  formatError?: (error: unknown) => string | null;
}): CreateSubfolderController => {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = useCallback(() => {
    setName("");
    setError(null);
    setCreating(true);
  }, []);

  const cancel = useCallback(() => {
    setCreating(false);
    setError(null);
  }, []);

  const reset = useCallback(() => {
    setCreating(false);
    setName("");
    setError(null);
  }, []);

  const submit = useCallback(async () => {
    const trimmedName = name.trim();
    if (!trimmedName || !parentId || busy) return;
    setBusy(true);
    setError(null);
    try {
      onCreated?.(await onCreate({ parentId, name: trimmedName }));
      setCreating(false);
      setName("");
    } catch (createFailure) {
      setError(formatError(createFailure));
    } finally {
      setBusy(false);
    }
  }, [busy, formatError, name, onCreate, onCreated, parentId]);

  return { creating, name, busy, error, setName, open, cancel, reset, submit };
};
