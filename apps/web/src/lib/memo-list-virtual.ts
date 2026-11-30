import type { MemoListDensity } from "@/lib/app-helpers";

export const MEMO_LIST_VIRTUAL_OVERSCAN = 10;
export const MEMO_LIST_MOBILE_ITEM_GAP_PX = 12;

/** Initial row height before measureElement. Matches MemoCard min-heights. */
export const estimateMemoListItemSize = (density: MemoListDensity, isDesktop: boolean, showCompactDescription = true) => {
  if (density === "compact") {
    if (!showCompactDescription) return isDesktop ? 38 : 46;
    return isDesktop ? 80 : 96;
  }

  return isDesktop ? 140 : 148;
};
