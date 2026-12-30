import { useEffect, useMemo, useState } from "react";
import type { Notebook } from "@edgeever/shared";
import { computeClientTitleMatchTier } from "@edgeever/shared/search-segmentation";
import { buildNotebookTree, type NotebookNode } from "./utils";
import { isPinyinQuery, searchTitlePinyin } from "./title-search";

export function searchNotebooks(notebooks: Notebook[], query: string, pinyin?: Map<string, number>) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const matches: { id: string; path: string; tier: number }[] = [];
  function visit(nodes: NotebookNode[], parent: string) {
    for (const node of nodes) {
      const path = parent ? `${parent} / ${node.name}` : node.name;
      const tier = Math.max(
        computeClientTitleMatchTier(node.name.toLowerCase(), term, []),
        pinyin?.get(node.name) ?? 0,
        path.toLowerCase().includes(term) ? 0.5 : 0,
      );
      if (tier) matches.push({ id: node.id, path, tier });
      visit(node.children, path);
    }
  }
  visit(buildNotebookTree(notebooks), "");
  return matches.sort((a, b) => b.tier - a.tier);
}

export function useNotebookSearch(notebooks: Notebook[], query: string) {
  const term = query.trim().toLowerCase();
  const [result, setResult] = useState<{ term: string; notebooks: Notebook[]; tiers: Map<string, number> }>();
  useEffect(() => {
    if (!isPinyinQuery(term)) return;
    let active = true;
    void searchTitlePinyin(notebooks.map(n => n.name), term).then(tiers => {
      if (active) setResult({ term, notebooks, tiers });
    });
    return () => { active = false; };
  }, [term, notebooks]);

  const tiers = result?.term === term && result.notebooks === notebooks ? result.tiers : undefined;
  return useMemo(() => searchNotebooks(notebooks, term, tiers), [notebooks, term, tiers]);
}
