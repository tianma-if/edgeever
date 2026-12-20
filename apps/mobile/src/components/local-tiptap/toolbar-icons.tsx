import type { MobileEditorToolbarActionId } from "@edgeever/shared/mobile-editor";
import type { ReactNode } from "react";

export const ToolbarButton = ({
  active = false,
  disabled = false,
  icon,
  label,
  onRun,
}: {
  active?: boolean;
  disabled?: boolean;
  icon: ReactNode;
  label: string;
  onRun: () => void;
}) => (
  <button
    aria-label={label}
    aria-pressed={active}
    className={active ? "is-active" : undefined}
    disabled={disabled}
    onMouseDown={(event) => event.preventDefault()}
    onClick={onRun}
    type="button"
  >
    {icon}
  </button>
);

const EditorIcon = ({ children, size, strokeWidth }: { children: ReactNode; size: number; strokeWidth: number }) => (
  <svg aria-hidden="true" fill="none" height={size} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} viewBox="0 0 24 24" width={size}>
    {children}
  </svg>
);

// Keep the same Lucide paths as the PWA toolbar without pulling the full icon
// barrel into the standalone DOM bundle (which adds roughly 1.8 MB in Metro).
const UndoIcon = () => (
  <EditorIcon size={18} strokeWidth={2}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
  </EditorIcon>
);

const RedoIcon = () => (
  <EditorIcon size={18} strokeWidth={2}>
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
  </EditorIcon>
);

const ImagePlusIcon = () => (
  <EditorIcon size={18} strokeWidth={2}>
    <path d="M16 5h6" />
    <path d="M19 2v6" />
    <path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5" />
    <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    <circle cx="9" cy="9" r="2" />
  </EditorIcon>
);

const BoldIcon = () => (
  <EditorIcon size={17} strokeWidth={2.4}>
    <path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />
  </EditorIcon>
);

const ListIcon = () => (
  <EditorIcon size={18} strokeWidth={2.2}>
    <path d="M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13" />
  </EditorIcon>
);

const ListTodoIcon = () => (
  <EditorIcon size={18} strokeWidth={2.1}>
    <rect height="6" rx="1" width="6" x="3" y="3" />
    <path d="m4.5 6 1 1 2-2M13 6h8" />
    <rect height="6" rx="1" width="6" x="3" y="15" />
    <path d="M13 18h8" />
  </EditorIcon>
);

const ListIndentIncreaseIcon = () => (
  <EditorIcon size={18} strokeWidth={2.1}>
    <path d="M4 5h16M4 12h10M4 19h16" />
    <path d="m14 9 3 3-3 3" />
  </EditorIcon>
);

const ListIndentDecreaseIcon = () => (
  <EditorIcon size={18} strokeWidth={2.1}>
    <path d="M4 5h16M10 12h10M4 19h16" />
    <path d="m10 9-3 3 3 3" />
  </EditorIcon>
);

const QuoteIcon = () => (
  <EditorIcon size={17} strokeWidth={2.2}>
    <path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
    <path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
  </EditorIcon>
);

const MinusIcon = () => (
  <EditorIcon size={18} strokeWidth={2.4}>
    <path d="M5 12h14" />
  </EditorIcon>
);

const HeadingLabelIcon = ({ label }: { label: string }) => (
  <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1 }}>{label}</span>
);

const OrderedListIcon = () => (
  <EditorIcon size={18} strokeWidth={2.1}>
    <path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
  </EditorIcon>
);

const CodeBlockIcon = () => (
  <EditorIcon size={17} strokeWidth={2.1}>
    <path d="m8 8-4 4 4 4M16 8l4 4-4 4M13 6l-2 12" />
  </EditorIcon>
);

const TableIcon = () => (
  <EditorIcon size={17} strokeWidth={2.1}>
    <rect height="16" rx="2" width="18" x="3" y="4" />
    <path d="M3 10h18M9 4v16M15 4v16" />
  </EditorIcon>
);

const DetailsIcon = () => (
  <EditorIcon size={17} strokeWidth={2.1}>
    <path d="m6 9 6 6 6-6" />
  </EditorIcon>
);

export const SparklesIcon = () => (
  <EditorIcon size={16} strokeWidth={2.1}>
    <path d="m12 3-1.9 4.1L6 9l4.1 1.9L12 15l1.9-4.1L18 9l-4.1-1.9Z" />
    <path d="m5 16-.8 1.8L2.5 19l1.7.8L5 21.5l.8-1.7 1.7-.8-1.7-.8Z" />
    <path d="m19 15-.7 1.4L17 17l1.3.6.7 1.4.7-1.4L21 17l-1.3-.6Z" />
  </EditorIcon>
);

export const MicIcon = () => (
  <EditorIcon size={18} strokeWidth={2}>
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" x2="12" y1="19" y2="22" />
  </EditorIcon>
);

export const MOBILE_TOOLBAR_ICONS: Record<MobileEditorToolbarActionId, ReactNode> = {
  undo: <UndoIcon />,
  redo: <RedoIcon />,
  image: <ImagePlusIcon />,
  bold: <BoldIcon />,
  heading1: <HeadingLabelIcon label="H1" />,
  heading2: <HeadingLabelIcon label="H2" />,
  heading3: <HeadingLabelIcon label="H3" />,
  bulletList: <ListIcon />,
  orderedList: <OrderedListIcon />,
  taskList: <ListTodoIcon />,
  increaseListIndent: <ListIndentIncreaseIcon />,
  decreaseListIndent: <ListIndentDecreaseIcon />,
  blockquote: <QuoteIcon />,
  codeBlock: <CodeBlockIcon />,
  table: <TableIcon />,
  details: <DetailsIcon />,
  horizontalRule: <MinusIcon />,
};
