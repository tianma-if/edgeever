import { useState, type DragEvent } from "react";
import { PinOff, Tag } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TagSummary } from "@edgeever/shared";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { setMemoDragPreview } from "@/lib/app-helpers";
import type { PinnedTagsSection } from "@/lib/pinned-tags";
import { cn } from "@/lib/utils";
import { PINNED_GROUP_DRAG_MIME } from "./pinned-group-drag";
import { SidebarSectionLabel } from "./SidebarPrimitives";

const PINNED_TAG_DRAG_MIME = "application/x-edgeever-pinned-tag";

type PinDropPosition = "before" | "after";

const getDropPosition = (event: DragEvent<HTMLElement>): PinDropPosition => {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
};

export const PinnedTagList = ({
  tags,
  tagSummaries,
  activeTag,
  section,
  onSelectTag,
  onUnpinTag,
  onMoveTag,
}: {
  tags: string[];
  tagSummaries: TagSummary[] | undefined;
  activeTag: string | null;
  section: PinnedTagsSection;
  onSelectTag: (tag: string) => void;
  onUnpinTag: (tag: string) => void;
  onMoveTag: (tag: string, targetTag: string, position: PinDropPosition) => void;
}) => {
  const { t } = useTranslation();
  const [dropTarget, setDropTarget] = useState<{ tag: string; position: PinDropPosition } | null>(null);
  if (tags.length === 0) return null;

  return (
    <section aria-label={t("notebookPane.pinnedTags")} data-pinned-tags>
      <div
        className="mb-2 flex items-center"
        data-pinned-group-handle
        draggable
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(PINNED_GROUP_DRAG_MIME, "group");
          setMemoDragPreview(event.dataTransfer, t("notebookPane.pinnedTags"));
        }}
        onKeyDown={(event) => {
          if (!event.altKey || event.key !== (section.belowNotebooks ? "ArrowUp" : "ArrowDown")) return;
          event.preventDefault();
          section.togglePlacement();
        }}
      >
        <SidebarSectionLabel
          icon={<Tag className="h-4 w-4" />}
          label={t("notebookPane.pinnedTags")}
          collapsed={section.collapsed}
          collapsible
          onToggle={section.toggleCollapsed}
          toggleLabel={t(section.collapsed ? "notebookPane.expandPinnedTags" : "notebookPane.collapsePinnedTags")}
        />
      </div>

      {!section.collapsed && (
        <div className="mb-4 space-y-1">
          {tags.map((tag) => {
            const selected = tag === activeTag;
            const count = tagSummaries ? tagSummaries.find((summary) => summary.name === tag)?.memoCount ?? 0 : null;
            const unpinLabel = t("tagsDialog.unpinAria", { name: tag });
            return (
              <div
                key={tag}
                data-pinned-tag={tag}
                className={cn(
                  "group relative flex h-9 cursor-pointer select-none items-center gap-1 rounded-md px-2 text-xs transition-all duration-200",
                  selected ? "edgeever-workspace-selection font-medium text-slate-950" : "text-slate-700 hover:bg-slate-50",
                )}
                draggable
                onClick={(event) => {
                  if (!(event.target as Element).closest("button")) onSelectTag(tag);
                }}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData(PINNED_TAG_DRAG_MIME, tag);
                  setMemoDragPreview(event.dataTransfer, tag);
                }}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes(PINNED_TAG_DRAG_MIME)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setDropTarget({ tag, position: getDropPosition(event) });
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
                }}
                onDragEnd={() => setDropTarget(null)}
                onDrop={(event) => {
                  const draggedTag = event.dataTransfer.getData(PINNED_TAG_DRAG_MIME);
                  setDropTarget(null);
                  if (!draggedTag) return;
                  event.preventDefault();
                  onMoveTag(draggedTag, tag, getDropPosition(event));
                }}
              >
                <span className="h-6 w-5 shrink-0" aria-hidden="true" />
                <button
                  data-pinned-tag-button
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  type="button"
                  aria-label={count === null
                    ? tag
                    : t(selected ? "notebookTree.currentWithCount" : "notebookTree.switchToWithCount", { name: tag, count })}
                  aria-current={selected ? "page" : undefined}
                  onClick={() => onSelectTag(tag)}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center" aria-hidden="true">
                    <Tag strokeWidth={2.35} className={cn("h-4 w-4 shrink-0", selected ? "text-slate-950" : "text-slate-500")} />
                  </span>
                  <span className={cn("truncate", selected ? "text-black dark:text-slate-950" : "text-slate-800 group-hover:text-slate-950")}>
                    {tag}
                  </span>
                  {count !== null && (
                    <span
                      className={cn(
                        "shrink-0 text-xs tabular-nums transition-colors duration-200",
                        selected ? "font-medium text-slate-900" : "font-normal text-slate-400 group-hover:text-slate-500",
                      )}
                      aria-hidden="true"
                    >
                      {count}
                    </span>
                  )}
                </button>
                <ButtonTooltip title={unpinLabel}>
                  <button
                    className={cn(
                      "edgeever-reveal-on-touch hidden h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors duration-150 group-focus-within:flex group-hover:flex",
                      selected ? "hover:bg-slate-200" : "hover:bg-slate-100",
                    )}
                    type="button"
                    aria-label={unpinLabel}
                    onClick={() => onUnpinTag(tag)}
                  >
                    <PinOff className="h-3.5 w-3.5" />
                  </button>
                </ButtonTooltip>
                {dropTarget?.tag === tag && (
                  <div
                    data-pin-drop-line
                    className={cn(
                      "pointer-events-none absolute left-5 right-2 z-30 h-[3px] animate-pulse rounded-full bg-slate-400 motion-reduce:animate-none",
                      dropTarget.position === "before" ? "top-0" : "bottom-0",
                    )}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
