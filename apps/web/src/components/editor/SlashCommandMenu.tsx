import { forwardRef, type ComponentType } from "react";
import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import {
  BetweenHorizontalStart,
  Bookmark,
  Bot,
  Braces,
  CalendarClock,
  CalendarDays,
  ChevronsDownUp,
  Clock3,
  FileUp,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Link,
  List,
  ListOrdered,
  ListTodo,
  Mic,
  PenTool,
  Pilcrow,
  Quote,
  Sigma,
  Table,
} from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandShortcut,
  COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME,
} from "@/components/ui/command";
import {
  createSuggestionPopupRenderer,
  useCommandSuggestionMenu,
  type CommandSuggestionMenuHandle,
} from "./command-menu-scroll";
import { getPreferredCodeBlockLanguage } from "@/lib/code-block";

export type SlashCommandId =
  | "ai"
  | "paragraph"
  | "heading-1"
  | "heading-2"
  | "heading-3"
  | "heading-4"
  | "heading-5"
  | "heading-6"
  | "bullet-list"
  | "ordered-list"
  | "task-list"
  | "blockquote"
  | "code-block"
  | "divider"
  | "fold"
  | "table"
  | "inline-math"
  | "block-math"
  | "current-date"
  | "current-time"
  | "current-date-time"
  | "attachment"
  | "voice-recording"
  | "note-link"
  | "external-link"
  | "bookmark-card"
  | "embedded-whiteboard";

type SlashCommandGroup = "suggested" | "basic" | "insert";
type SlashCommandIcon = ComponentType<{ className?: string }>;

export type SlashCommandLabels = {
  menu: string;
  empty: string;
  close: string;
  groups: Record<SlashCommandGroup, string>;
  items: Record<SlashCommandId, string>;
};

export type SlashCommandActions = {
  openAi: () => void;
  openAttachmentPicker: () => void;
  startVoiceRecording: () => void;
  openExternalLinkPicker: () => void;
  openNoteLinkPicker: () => void;
  openMathFormula: (kind: "inline" | "block", range?: { from: number; to: number }) => void;
  insertEmbeddedWhiteboard: () => void;
};

export type SlashCommandItem = {
  command: string;
  id: SlashCommandId;
  group: SlashCommandGroup;
  icon: SlashCommandIcon;
  keywords: string[];
  label: string;
};

const slashCommandPluginKey = new PluginKey("edgeever-slash-command");

const padDatePart = (value: number) => String(value).padStart(2, "0");

export const formatCurrentDate = (date: Date) =>
  `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;

export const formatCurrentTime = (date: Date) =>
  `${padDatePart(date.getHours())}:${padDatePart(date.getMinutes())}`;

export const formatCurrentDateTime = (date: Date) =>
  `${formatCurrentDate(date)} ${formatCurrentTime(date)}`;

export const createSlashCommandItems = (labels: SlashCommandLabels): SlashCommandItem[] => [
  { id: "ai", command: "ai", group: "suggested", icon: Bot, label: labels.items.ai, keywords: ["assistant", "人工智能", "智能", "写作"] },
  { id: "paragraph", command: "text", group: "basic", icon: Pilcrow, label: labels.items.paragraph, keywords: ["paragraph", "正文", "文本"] },
  { id: "heading-1", command: "h1", group: "basic", icon: Heading1, label: labels.items["heading-1"], keywords: ["heading", "标题"] },
  { id: "heading-2", command: "h2", group: "basic", icon: Heading2, label: labels.items["heading-2"], keywords: ["heading", "标题"] },
  { id: "heading-3", command: "h3", group: "basic", icon: Heading3, label: labels.items["heading-3"], keywords: ["heading", "标题"] },
  { id: "heading-4", command: "h4", group: "basic", icon: Heading4, label: labels.items["heading-4"], keywords: ["heading", "标题"] },
  { id: "heading-5", command: "h5", group: "basic", icon: Heading5, label: labels.items["heading-5"], keywords: ["heading", "标题"] },
  { id: "heading-6", command: "h6", group: "basic", icon: Heading6, label: labels.items["heading-6"], keywords: ["heading", "标题"] },
  { id: "current-date", command: "date", group: "basic", icon: CalendarDays, label: labels.items["current-date"], keywords: ["today", "日期", "今天"] },
  { id: "current-time", command: "time", group: "basic", icon: Clock3, label: labels.items["current-time"], keywords: ["now", "时间", "现在"] },
  { id: "current-date-time", command: "datetime", group: "basic", icon: CalendarClock, label: labels.items["current-date-time"], keywords: ["timestamp", "日期时间", "时间戳"] },
  { id: "bullet-list", command: "bullet", group: "basic", icon: List, label: labels.items["bullet-list"], keywords: ["list", "无序", "列表"] },
  { id: "ordered-list", command: "numbered", group: "basic", icon: ListOrdered, label: labels.items["ordered-list"], keywords: ["ordered", "list", "有序", "编号"] },
  { id: "task-list", command: "task", group: "basic", icon: ListTodo, label: labels.items["task-list"], keywords: ["todo", "check", "任务", "待办"] },
  { id: "blockquote", command: "quote", group: "basic", icon: Quote, label: labels.items.blockquote, keywords: ["引用"] },
  { id: "code-block", command: "code", group: "basic", icon: Braces, label: labels.items["code-block"], keywords: ["代码"] },
  { id: "divider", command: "divider", group: "insert", icon: BetweenHorizontalStart, label: labels.items.divider, keywords: ["rule", "分割", "分隔"] },
  { id: "fold", command: "fold", group: "insert", icon: ChevronsDownUp, label: labels.items.fold, keywords: ["collapse", "spoiler", "折叠", "折りたたみ"] },
  { id: "table", command: "table", group: "insert", icon: Table, label: labels.items.table, keywords: ["表格"] },
  { id: "inline-math", command: "math", group: "insert", icon: Sigma, label: labels.items["inline-math"], keywords: ["latex", "formula", "katex", "公式", "数学", "数式"] },
  { id: "block-math", command: "equation", group: "insert", icon: Sigma, label: labels.items["block-math"], keywords: ["latex", "formula", "display", "katex", "块级公式", "独立公式", "数式"] },
  { id: "attachment", command: "upload", group: "insert", icon: FileUp, label: labels.items.attachment, keywords: ["file", "attachment", "文件", "上传", "附件"] },
  { id: "voice-recording", command: "record", group: "insert", icon: Mic, label: labels.items["voice-recording"], keywords: ["audio", "voice", "mic", "microphone", "record", "语音", "录音", "麦克风"] },
  { id: "note-link", command: "note", group: "insert", icon: Link, label: labels.items["note-link"], keywords: ["link", "memo", "card", "reference", "笔记", "引用", "卡片"] },
  { id: "external-link", command: "link", group: "insert", icon: Link, label: labels.items["external-link"], keywords: ["url", "web", "链接", "网址"] },
  { id: "bookmark-card", command: "bookmark", group: "insert", icon: Bookmark, label: labels.items["bookmark-card"], keywords: ["url", "web", "card", "bookmark", "书签", "卡片", "链接卡片"] },
  { id: "embedded-whiteboard", command: "draw", group: "insert", icon: PenTool, label: labels.items["embedded-whiteboard"], keywords: ["whiteboard", "draw", "sketch", "canvas", "excalidraw", "手写", "绘图", "画板", "涂鸦", "草图"] },
];

const getSearchableValues = (item: SlashCommandItem) => [item.command, item.label, item.id, ...item.keywords];

export const filterSlashCommandItems = (items: SlashCommandItem[], query: string) => {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return items;
  return items.filter((item) => getSearchableValues(item)
    .some((value) => value.toLocaleLowerCase().includes(normalizedQuery)));
};

/**
 * Literal matches first; pinyin is only a fallback, so existing queries keep their results and order.
 * It needs two Latin letters, as in table search, and loads on demand to stay out of the editor bundle.
 */
export const searchSlashCommandItems = async (items: SlashCommandItem[], query: string) => {
  const matches = filterSlashCommandItems(items, query);
  const term = query.trim().toLowerCase();
  if (matches.length || !/[a-z].*[a-z]/u.test(term)) return matches;
  const pinyin = await import("@/lib/pinyin-search").catch(() => undefined);
  if (!pinyin) return matches;
  // Drop spaces so "标题 2" is also found by "bt2".
  return items.filter((item) => getSearchableValues(item)
    .some((value) => pinyin.matchPinyin(pinyin.indexText(value.replace(/\s/gu, "")), term).length > 0));
};

type SlashCommandMenuProps = SuggestionProps<SlashCommandItem, SlashCommandItem> & {
  labels: SlashCommandLabels;
};

export type SlashCommandMenuHandle = CommandSuggestionMenuHandle;

const GROUP_ORDER: SlashCommandGroup[] = ["suggested", "basic", "insert"];

export const SlashCommandMenu = forwardRef<SlashCommandMenuHandle, SlashCommandMenuProps>(
  ({ command, items, labels }, ref) => {
    const {
      listRef,
      selectedItem,
      pointerSelectionDisabled,
      handleValueChange,
      handlePointerMove,
    } = useCommandSuggestionMenu({
      items,
      command,
      ref,
    });

    return (
      <Command
        aria-label={labels.menu}
        className="w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border border-slate-200 shadow-2xl ring-1 ring-slate-950/5"
        disablePointerSelection={pointerSelectionDisabled}
        shouldFilter={false}
        value={selectedItem?.id}
        onPointerMove={handlePointerMove}
        onValueChange={handleValueChange}
      >
        <CommandList ref={listRef} className="max-h-[min(24rem,60dvh)] p-1.5">
          <CommandEmpty>{labels.empty}</CommandEmpty>
          {GROUP_ORDER.map((group) => {
            const groupItems = items.filter((item) => item.group === group);
            return groupItems.length ? (
              <CommandGroup key={group} heading={labels.groups[group]}>
                {groupItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <CommandItem
                      key={item.id}
                      value={item.id}
                      keywords={item.keywords}
                      className={COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME}
                      onMouseDown={(event) => event.preventDefault()}
                      onSelect={() => command(item)}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-slate-500" />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <CommandShortcut className="font-mono tracking-normal">/{item.command}</CommandShortcut>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null;
          })}
        </CommandList>
        <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-xs text-slate-400">
          <span>↑↓ · Enter</span>
          <span>{labels.close} · Esc</span>
        </div>
      </Command>
    );
  },
);
SlashCommandMenu.displayName = "SlashCommandMenu";

const runSlashCommand = ({
  actions,
  editor,
  item,
  range,
}: {
  actions: SlashCommandActions;
  editor: Editor;
  item: SlashCommandItem;
  range: Range;
}) => {
  const chain = editor.chain().focus().deleteRange(range);
  switch (item.id) {
    case "ai":
      chain.run();
      window.requestAnimationFrame(actions.openAi);
      break;
    case "paragraph": chain.setParagraph().run(); break;
    case "heading-1": chain.setHeading({ level: 1 }).run(); break;
    case "heading-2": chain.setHeading({ level: 2 }).run(); break;
    case "heading-3": chain.setHeading({ level: 3 }).run(); break;
    case "heading-4": chain.setHeading({ level: 4 }).run(); break;
    case "heading-5": chain.setHeading({ level: 5 }).run(); break;
    case "heading-6": chain.setHeading({ level: 6 }).run(); break;
    case "bullet-list": chain.toggleBulletList().run(); break;
    case "ordered-list": chain.toggleOrderedList().run(); break;
    case "task-list": chain.toggleTaskList().run(); break;
    case "blockquote": chain.toggleBlockquote().run(); break;
    case "code-block": chain.setCodeBlock({ language: getPreferredCodeBlockLanguage() }).run(); break;
    case "divider": chain.setHorizontalRule().run(); break;
    case "fold": chain.setDetails().run(); break;
    case "table": chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); break;
    case "inline-math":
      chain.run();
      actions.openMathFormula("inline", { from: range.from, to: range.from });
      break;
    case "block-math":
      chain.run();
      actions.openMathFormula("block", { from: range.from, to: range.from });
      break;
    case "current-date": chain.insertContent(formatCurrentDate(new Date())).run(); break;
    case "current-time": chain.insertContent(formatCurrentTime(new Date())).run(); break;
    case "current-date-time": chain.insertContent(formatCurrentDateTime(new Date())).run(); break;
    case "attachment":
      chain.run();
      window.requestAnimationFrame(actions.openAttachmentPicker);
      break;
    case "voice-recording":
      chain.run();
      window.requestAnimationFrame(actions.startVoiceRecording);
      break;
    case "note-link":
      chain.run();
      window.requestAnimationFrame(actions.openNoteLinkPicker);
      break;
    case "external-link":
    case "bookmark-card":
      chain.run();
      window.requestAnimationFrame(actions.openExternalLinkPicker);
      break;
    case "embedded-whiteboard":
      chain.run();
      window.requestAnimationFrame(actions.insertEmbeddedWhiteboard);
      break;
  }
};

export const createSlashCommandExtension = ({
  actions,
  getLabels,
}: {
  actions: SlashCommandActions;
  getLabels: () => SlashCommandLabels;
}) => Extension.create({
  name: "edgeeverSlashCommand",
  addProseMirrorPlugins() {
    return [Suggestion<SlashCommandItem, SlashCommandItem>({
      editor: this.editor,
      pluginKey: slashCommandPluginKey,
      char: "/",
      allowedPrefixes: [" "],
      placement: "bottom-start",
      offset: { mainAxis: 6 },
      decorationClass: "edgeever-slash-command-query",
      allow: ({ state, range }) => {
        const position = state.doc.resolve(range.from);
        return this.editor.isEditable && position.parent.type.name === "paragraph";
      },
      // No `initialItems`: they would stay selectable while pinyin loads, so Enter could run an unrelated command.
      items: ({ query }) => searchSlashCommandItems(createSlashCommandItems(getLabels()), query),
      command: ({ editor, range, props }) => runSlashCommand({ actions, editor, item: props, range }),
      render: createSuggestionPopupRenderer(SlashCommandMenu, () => ({
        labels: getLabels(),
      })),
    })];
  },
});
