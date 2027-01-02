import type { MemoSortMode } from "@edgeever/client/mobile";

const orders: Record<MemoSortMode, string> = {
  "updated-desc": "updated_at DESC, id DESC",
  "updated-asc": "updated_at ASC, id ASC",
  "created-desc": "created_at DESC, id DESC",
  "created-asc": "created_at ASC, id ASC",
  "title-asc": "title COLLATE NOCASE ASC, updated_at DESC, id DESC",
  "title-desc": "title COLLATE NOCASE DESC, updated_at DESC, id DESC",
};

export const memoListOrder = ({ trash, sort = "updated-desc", pinnedFirst = true }: {
  trash?: boolean;
  sort?: MemoSortMode;
  pinnedFirst?: boolean;
}) => {
  if (trash) return "deleted_at DESC, id DESC";
  return (pinnedFirst ? "is_pinned DESC, " : "") + orders[sort];
};
