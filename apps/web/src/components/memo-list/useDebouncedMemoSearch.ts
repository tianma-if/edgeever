import { useCallback, useEffect, useRef, useState } from "react";

export const MEMO_LIST_SEARCH_DEBOUNCE_MS = 180;

type UseDebouncedMemoSearchOptions = {
  search: string;
  onSearch: (query: string) => void;
  onClearSelection: () => void;
  debounceMs?: number;
};

/**
 * Keeps the list search input responsive while debouncing commits and
 * deferring updates during active IME composition.
 */
export const useDebouncedMemoSearch = ({
  search,
  onSearch,
  onClearSelection,
  debounceMs = MEMO_LIST_SEARCH_DEBOUNCE_MS,
}: UseDebouncedMemoSearchOptions) => {
  const [draftSearch, setDraftSearch] = useState(search);
  const lastCommittedSearchRef = useRef(search);
  const debounceTimerRef = useRef<number | null>(null);
  const composingRef = useRef(false);

  const clearPendingDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (search === lastCommittedSearchRef.current) return;
    clearPendingDebounce();
    composingRef.current = false;
    lastCommittedSearchRef.current = search;
    setDraftSearch(search);
  }, [clearPendingDebounce, search]);

  useEffect(() => clearPendingDebounce, [clearPendingDebounce]);

  const commitSearch = useCallback((value: string) => {
    clearPendingDebounce();
    lastCommittedSearchRef.current = value;
    if (value !== search) {
      onClearSelection();
      onSearch(value);
    }
  }, [clearPendingDebounce, onClearSelection, onSearch, search]);

  const scheduleCommit = useCallback((value: string) => {
    clearPendingDebounce();
    if (value === "") {
      commitSearch("");
      return;
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      commitSearch(value);
    }, debounceMs);
  }, [clearPendingDebounce, commitSearch, debounceMs]);

  const handleSearchChange = useCallback((value: string) => {
    setDraftSearch(value);
    if (composingRef.current) {
      clearPendingDebounce();
      return;
    }
    scheduleCommit(value);
  }, [clearPendingDebounce, scheduleCommit]);

  const handleSearchCompositionStart = useCallback(() => {
    composingRef.current = true;
    clearPendingDebounce();
  }, [clearPendingDebounce]);

  const handleSearchCompositionEnd = useCallback((value: string) => {
    composingRef.current = false;
    setDraftSearch(value);
    scheduleCommit(value);
  }, [scheduleCommit]);

  const clearSearchImmediately = useCallback(() => {
    composingRef.current = false;
    setDraftSearch("");
    commitSearch("");
  }, [commitSearch]);

  return {
    draftSearch,
    handleSearchChange,
    handleSearchCompositionStart,
    handleSearchCompositionEnd,
    clearSearchImmediately,
  };
};
