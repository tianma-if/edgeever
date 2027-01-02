import { NOTE_PROSE_FONT_SIZES, type ResolvedNoteProse } from "@edgeever/shared";
import { useTranslation } from "react-i18next";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

type FontSize = ResolvedNoteProse["fontSize"];

export function MobileReadingSize({ size, onChange }: { size: FontSize; onChange: (size: FontSize) => void }) {
  const { t } = useTranslation();
  const index = NOTE_PROSE_FONT_SIZES.indexOf(size);
  const label = t("settings.editorBodyFontSizeTitle");
  const step = (direction: -1 | 1) => {
    const next = NOTE_PROSE_FONT_SIZES[index + direction];
    const action = direction < 0 ? "A−" : "A+";
    return (
      <DropdownMenuItem
        className="h-11 w-11 justify-center text-base"
        aria-label={`${label} ${action}`}
        disabled={next === undefined}
        onSelect={(event) => {
          // Keep the menu open for repeated taps while previewing the note.
          event.preventDefault();
          if (next !== undefined) onChange(next);
        }}
      >
        {action}
      </DropdownMenuItem>
    );
  };
  return (
    <div className="flex items-center justify-between border-b border-border">
      {step(-1)}
      <span className="text-sm tabular-nums" aria-live="polite">{size}px</span>
      {step(1)}
    </div>
  );
}
