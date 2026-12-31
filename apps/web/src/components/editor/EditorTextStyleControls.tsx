import { useRef, useState, type MouseEvent } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import { AArrowDown, AArrowUp, Ban, Type } from "lucide-react";
import { canApplyTextStyle, canStepFontSize, stepFontSize } from "@edgeever/shared";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { hasAiTextSelection } from "@/components/editor/useAiBubbleMenu";

// Swatch colors are applied inline as user-picked colors; green hues stay out so
// brand green remains exclusive to the "new note" button.
const TEXT_COLORS = ["#6b7280", "#dc2626", "#ea580c", "#ca8a04", "#2563eb", "#7c3aed", "#db2777"] as const;
// Backgrounds are translucent tints: an opaque light fill would hide the light
// text of the dark editor themes.
const BACKGROUND_TINT_ALPHA = 0.25;
const CUSTOM_COLOR_FALLBACK = "#2563eb";
const NEUTRAL_INDICATOR = "#94a3b8";
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const RGB_COLOR = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+\s*)?\)$/i;

const rgbToHex = (red: number, green: number, blue: number): string =>
  `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;

/** Browsers rewrite pasted hex colors as `rgb()`; swatches and the color input need hex. */
export const toHexColor = (value: string | null | undefined): string | null => {
  if (!value) return null;
  if (HEX_COLOR.test(value)) return value.toLowerCase();
  const rgb = RGB_COLOR.exec(value);
  if (!rgb) return null;
  return rgbToHex(Number(rgb[1]), Number(rgb[2]), Number(rgb[3]));
};

/** Background fills are stored as translucent tints so both light and dark themes stay readable. */
export const toBackgroundTint = (hex: string): string => {
  const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
  return `rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, ${BACKGROUND_TINT_ALPHA})`;
};

const TOOLBAR_BUTTON_CLASS_NAME =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition disabled:pointer-events-none disabled:opacity-40";
const TOOLBAR_BUTTON_ACTIVE_CLASS_NAME = "bg-slate-200/80 text-slate-900";
const TOOLBAR_BUTTON_IDLE_CLASS_NAME = "bg-transparent text-slate-500 hover:bg-slate-100 hover:text-slate-800";
const PANEL_BUTTON_CLASS_NAME =
  "flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 disabled:pointer-events-none disabled:opacity-40";
const SWATCH_CLASS_NAME =
  "h-5 w-5 shrink-0 rounded-full border border-black/10 transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500";
const SWATCH_SELECTED_CLASS_NAME = "ring-2 ring-slate-400 ring-offset-2 ring-offset-card";

type TextStyleSnapshot = {
  hasTextSelection: boolean;
  canIncrease: boolean;
  canDecrease: boolean;
  canStyle: boolean;
  fontSize: string | null;
  color: string | null;
  backgroundColor: string | null;
};

const EMPTY_SNAPSHOT: TextStyleSnapshot = {
  hasTextSelection: false,
  canIncrease: false,
  canDecrease: false,
  canStyle: false,
  fontSize: null,
  color: null,
  backgroundColor: null,
};

const readStyleValue = (editor: Editor, attribute: "fontSize" | "color" | "backgroundColor"): string | null => {
  const value = editor.getAttributes("textStyle")[attribute];
  return typeof value === "string" && value ? value : null;
};

// Panel controls must not take the selection away from the editor.
const keepEditorSelection = (event: MouseEvent) => event.preventDefault();

type ColorRowProps = {
  colors: readonly string[];
  onPick: (color: string | null) => void;
  title: string;
  toValue: (hex: string) => string;
  value: string | null;
};

const ColorRow = ({ colors, onPick, title, toValue, value }: ColorRowProps) => {
  const { t } = useTranslation();
  const hexValue = toHexColor(value);
  const defaultLabel = t("editorToolbar.textStyleDefault");

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-slate-500">{title}</span>
      <div className="flex items-center gap-1" role="group" aria-label={title}>
        {colors.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-label={`${title} ${hex}`}
            aria-pressed={hexValue === hex ? true : undefined}
            className={cn(SWATCH_CLASS_NAME, hexValue === hex && SWATCH_SELECTED_CLASS_NAME)}
            style={{ backgroundColor: toValue(hex) }}
            onMouseDown={keepEditorSelection}
            onClick={() => onPick(toValue(hex))}
          />
        ))}
        <input
          type="color"
          aria-label={t("editorToolbar.textStyleCustomColor")}
          value={hexValue ?? CUSTOM_COLOR_FALLBACK}
          onChange={(event) => onPick(toValue(event.target.value))}
          onMouseDown={keepEditorSelection}
          className="h-5 w-7 cursor-pointer overflow-hidden rounded-md border border-slate-200 bg-card p-0.5 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0"
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`${title} ${defaultLabel}`}
              disabled={!value}
              className={cn(PANEL_BUTTON_CLASS_NAME, "h-5 w-5 justify-center px-0")}
              onMouseDown={keepEditorSelection}
              onClick={() => onPick(null)}
            >
              <Ban aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{defaultLabel}</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
};

/**
 * One "Text style" entry for the toolbar row: the row is a single clipped line, so four
 * extra buttons would push the list, quote and table tools out of view on common widths.
 * The panel stays open across actions so a size can be stepped more than once.
 */
export const EditorTextStyleControls = ({ disabled, editor }: { disabled: boolean; editor: Editor | null }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // Escape hands the caret back to the text; a click elsewhere keeps focus where it landed.
  const refocusAfterCloseRef = useRef(false);
  const snapshot = useEditorState({
    editor,
    selector: ({ editor: current }): TextStyleSnapshot => {
      if (!current || current.isDestroyed) return EMPTY_SNAPSHOT;
      try {
        const hasTextSelection = hasAiTextSelection(current.state);
        return {
          hasTextSelection,
          canIncrease: canStepFontSize(current.state, 1),
          canDecrease: canStepFontSize(current.state, -1),
          canStyle: hasTextSelection && canApplyTextStyle(current.state),
          fontSize: readStyleValue(current, "fontSize"),
          color: readStyleValue(current, "color"),
          backgroundColor: readStyleValue(current, "backgroundColor"),
        };
      } catch {
        return EMPTY_SNAPSHOT;
      }
    },
  }) ?? EMPTY_SNAPSHOT;

  const run = (command: (current: Editor) => void) => {
    if (!editor || editor.isDestroyed || disabled) return;
    try {
      command(editor);
    } catch {
      // A destroyed or mid-hydration editor must not break the toolbar.
    }
  };

  const title = t("editorToolbar.textStyle");
  const hasStyle = Boolean(snapshot.fontSize || snapshot.color || snapshot.backgroundColor);
  const entryDisabled = disabled || !(snapshot.canIncrease || snapshot.canDecrease || snapshot.canStyle);
  // Only a real text selection can be styled, so a collapsed caret disables the entry.
  const hint = !disabled && !snapshot.hasTextSelection ? t("editorToolbar.textStyleSelectionHint") : null;
  const increaseLabel = t("editorToolbar.increaseFontSize");
  const decreaseLabel = t("editorToolbar.decreaseFontSize");
  const textColorTitle = t("editorToolbar.textColor");
  const backgroundTitle = t("editorToolbar.textBackgroundColor");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* A disabled button swallows pointer events, so the wrapper carries the tooltip. */}
          <span className="inline-flex shrink-0">
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(TOOLBAR_BUTTON_CLASS_NAME, "relative", hasStyle ? TOOLBAR_BUTTON_ACTIVE_CLASS_NAME : TOOLBAR_BUTTON_IDLE_CLASS_NAME)}
                aria-label={title}
                aria-pressed={hasStyle || undefined}
                disabled={entryDisabled}
                onMouseDown={keepEditorSelection}
              >
                <Type aria-hidden="true" className="h-4 w-4" />
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 left-1/2 h-[3px] w-4 -translate-x-1/2 rounded-full"
                  style={{ backgroundColor: snapshot.backgroundColor ?? snapshot.color ?? NEUTRAL_INDICATOR }}
                />
              </button>
            </PopoverTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom">{hint ? `${title} · ${hint}` : title}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="start"
        className="w-auto p-2"
        onEscapeKeyDown={() => {
          refocusAfterCloseRef.current = true;
        }}
        onCloseAutoFocus={(event) => {
          if (!refocusAfterCloseRef.current) return;
          event.preventDefault();
          refocusAfterCloseRef.current = false;
          run((current) => current.commands.focus());
        }}
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1" role="group" aria-label={title}>
            <button
              type="button"
              aria-label={increaseLabel}
              className={PANEL_BUTTON_CLASS_NAME}
              disabled={disabled || !snapshot.canIncrease}
              onMouseDown={keepEditorSelection}
              onClick={() => run((current) => current.chain().command(stepFontSize(1)).run())}
            >
              <AArrowUp aria-hidden="true" className="h-4 w-4" />
              {increaseLabel}
            </button>
            <button
              type="button"
              aria-label={decreaseLabel}
              className={PANEL_BUTTON_CLASS_NAME}
              disabled={disabled || !snapshot.canDecrease}
              onMouseDown={keepEditorSelection}
              onClick={() => run((current) => current.chain().command(stepFontSize(-1)).run())}
            >
              <AArrowDown aria-hidden="true" className="h-4 w-4" />
              {decreaseLabel}
            </button>
          </div>
          <ColorRow
            colors={TEXT_COLORS}
            title={textColorTitle}
            toValue={(hex) => hex}
            value={snapshot.color}
            onPick={(color) => run((current) => {
              if (color) {
                current.chain().setColor(color).run();
                return;
              }
              current.chain().unsetColor().run();
            })}
          />
          <ColorRow
            colors={TEXT_COLORS}
            title={backgroundTitle}
            toValue={toBackgroundTint}
            value={snapshot.backgroundColor}
            onPick={(color) => run((current) => {
              if (color) {
                current.chain().setBackgroundColor(color).run();
                return;
              }
              current.chain().unsetBackgroundColor().run();
            })}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
};
