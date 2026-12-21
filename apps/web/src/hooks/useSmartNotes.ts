import { useEffect, useRef, useState } from "react";
import { MEMO_ID_REMAPPED_EVENT } from "@/lib/sync-events";
import { defaultCategories, operators, type Category } from "@/lib/web-categories";

type Visit = { id: string; at: number };
type Preferences = { categories: Category[]; visits: Visit[]; selected: string };

function loadPreferences(key: string): Preferences {
  const initial = { categories: defaultCategories, visits: [], selected: "all" };
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!value) return initial;
    const valid = Array.isArray(value.categories) && value.categories[0]?.id === "all"
      && value.categories.every((item: Category) => typeof item?.id === "string"
        && (item.name === undefined || typeof item.name === "string")
        && Array.isArray(item.rules) && item.rules.every(rule => Object.hasOwn(operators, rule.field)
          && typeof rule.value === "string" && operators[rule.field].some(op => op === rule.op))
        && (item.sorts === undefined || (Array.isArray(item.sorts) && item.sorts.every(sort =>
          typeof sort.fieldId === "string" && ["asc", "desc"].includes(sort.direction)))));
    return {
      categories: valid ? value.categories : defaultCategories,
      selected: typeof value.selected === "string" ? value.selected : "all",
      visits: Array.isArray(value.visits) ? value.visits.filter((visit: Visit) =>
        typeof visit?.id === "string" && Number.isFinite(visit.at)).slice(0, 500) : [],
    };
  } catch { return initial; }
}

export function useSmartNotes(scope: string, memoId: string | undefined, eligible: boolean) {
  const key = `edgeever:smart-notes:${scope}`;
  const [preferences, setPreferences] = useState(() => loadPreferences(key));
  const [requested, setRequested] = useState(false);
  const visible = requested && eligible;
  const positions = useRef(new Map<string, { top: number; left: number }>());
  const { categories, visits, selected } = preferences;
  const category = categories.find(item => item.id === selected && !item.hidden) ?? categories[0]!;

  useEffect(() => {
    if (!eligible) setRequested(false);
  }, [eligible, requested]);
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(preferences)); } catch {
      // Keep the current session usable when storage is unavailable.
    }
  }, [key, preferences]);
  useEffect(() => {
    if (!memoId || visible) return;
    const at = Date.now();
    setPreferences(prev => ({ ...prev,
      visits: [{ id: memoId, at }, ...prev.visits.filter(item => item.id !== memoId)].slice(0, 500),
    }));
  }, [memoId, visible]);
  useEffect(() => {
    const remap = (event: Event) => {
      const ids = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
      setPreferences(prev => ({ ...prev, visits: prev.visits.map(item => ({ ...item, id: ids.get(item.id) ?? item.id })) }));
    };
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, remap);
    return () => window.removeEventListener(MEMO_ID_REMAPPED_EVENT, remap);
  }, []);

  return {
    key, visible, category, categories, visits, positions,
    open: () => setRequested(true),
    close: () => setRequested(false),
    selectCategory: (item: Category) => setPreferences(prev => ({ ...prev, selected: item.id })),
    setCategories: (next: Category[]) => setPreferences(prev => ({ ...prev, categories: next })),
    clearVisits: () => setPreferences(prev => ({ ...prev, visits: [] })),
  };
}
