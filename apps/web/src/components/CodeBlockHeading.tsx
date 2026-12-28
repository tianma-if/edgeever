import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown } from "lucide-react";
import { MAX_CODE_BLOCK_TITLE_LENGTH, normalizeCodeBlockTitle } from "@edgeever/shared";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  getCodeBlockLanguageLabel,
  getCodeBlockLanguageValue,
  searchCodeBlockLanguages,
  shouldUpdateCodeBlockLanguage,
} from "@/lib/code-block";

type CodeBlockHeadingProps = {
  language: unknown;
  description?: unknown;
  editable: boolean;
  onLanguageChange?: (language: string) => void;
  onTitleChange?: (title: string | null) => void;
};

type CodeBlockLanguageComboboxProps = {
  value: string;
  rawLanguage: unknown;
  label: string;
  plainTextLabel: string;
  onValueChange: (language: string) => void;
};

const DESCRIPTION_TOOLTIP_CONTENT_CLASS = "max-w-[min(32rem,calc(100vw-2rem))] break-words";

const CodeBlockLanguageCombobox = ({
  value,
  rawLanguage,
  label,
  plainTextLabel,
  onValueChange,
}: CodeBlockLanguageComboboxProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeValue, setActiveValue] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  // The catalog is small and the search index is built at module load, so
  // filtering synchronously keeps keyboard selection in step with the query;
  // the list unmounts when the popover closes.
  const results = useMemo(
    () => searchCodeBlockLanguages(query, plainTextLabel),
    [query, plainTextLabel],
  );
  const highlightedValue = results.some((option) => option.value === activeValue)
    ? activeValue
    : results[0]?.value ?? "";

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    setQuery("");
    if (nextOpen) setActiveValue(value);
  };

  const selectLanguage = (nextValue: string) => {
    if (shouldUpdateCodeBlockLanguage(rawLanguage, nextValue)) onValueChange(nextValue);
    setOpen(false);
    setQuery("");
  };

  const handleQueryChange = (nextQuery: string) => {
    setQuery(nextQuery);
    // A new query changes the ranking: default to its top match rather than
    // keeping a previous highlight such as the current language.
    setActiveValue("");
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-label={t("editorToolbar.codeLanguage")}
          aria-haspopup="listbox"
          aria-expanded={open}
          className="edgeever-code-language-select"
        >
          <span>{label}</span>
          <ChevronDown aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="edgeever-code-language-popover w-56 max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border-border bg-card p-0 shadow-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <Command
          label={t("editorToolbar.searchCodeLanguage")}
          shouldFilter={false}
          value={highlightedValue}
          onValueChange={setActiveValue}
          loop
          className="bg-card"
        >
          <CommandInput
            ref={inputRef}
            value={query}
            onValueChange={handleQueryChange}
            placeholder={t("editorToolbar.searchCodeLanguage")}
            aria-label={t("editorToolbar.searchCodeLanguage")}
            autoComplete="off"
            spellCheck={false}
            maxLength={64}
          />
          <CommandList className="max-h-64 overflow-y-auto p-1">
            {results.length === 0 ? (
              <div className="px-2 py-4 text-center text-xs text-slate-500" role="status">
                {t("editorToolbar.codeLanguageNoResults")}
              </div>
            ) : (
              <CommandGroup className="p-0">
                {results.map((option) => (
                  <CommandItem
                    key={option.value}
                    value={option.value}
                    className="min-h-8 px-2 py-1.5 text-xs"
                    onSelect={() => selectLanguage(option.value)}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {option.value === "plaintext" ? plainTextLabel : option.label}
                    </span>
                    {option.value === value ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};

export const CodeBlockHeading = ({
  language,
  description,
  editable,
  onLanguageChange,
  onTitleChange,
}: CodeBlockHeadingProps) => {
  const { t } = useTranslation();
  const languageValue = getCodeBlockLanguageValue(language);
  const plainTextLabel = t("editorToolbar.plainText");
  const languageLabel = getCodeBlockLanguageLabel(language, plainTextLabel);
  const normalizedTitle = normalizeCodeBlockTitle(description);
  const [titleDraft, setTitleDraft] = useState(normalizedTitle);
  const [descriptionTruncated, setDescriptionTruncated] = useState(false);
  const descriptionInputRef = useRef<HTMLInputElement>(null);
  const descriptionTextRef = useRef<HTMLSpanElement>(null);
  const descriptionLimitId = useId();

  useEffect(() => {
    setTitleDraft(normalizedTitle);
  }, [normalizedTitle]);

  useLayoutEffect(() => {
    const element = editable ? descriptionInputRef.current : descriptionTextRef.current;
    if (!element) {
      setDescriptionTruncated(false);
      return;
    }
    let disposed = false;
    const measure = () => {
      if (disposed) return;
      const next = element.scrollWidth > element.clientWidth;
      setDescriptionTruncated((current) => (current === next ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    document.fonts.ready.then(measure);
    return () => {
      disposed = true;
      observer.disconnect();
    };
  }, [editable, normalizedTitle]);

  useLayoutEffect(() => {
    const element = editable ? descriptionInputRef.current : descriptionTextRef.current;
    if (!element) return;
    const next = element.scrollWidth > element.clientWidth;
    setDescriptionTruncated((current) => (current === next ? current : next));
  }, [editable, titleDraft, normalizedTitle]);

  const commitTitle = () => {
    const nextTitle = normalizeCodeBlockTitle(titleDraft);
    setTitleDraft(nextTitle);
    if (nextTitle === normalizedTitle) return;
    onTitleChange?.(nextTitle || null);
  };

  if (!editable) {
    return (
      <div className="edgeever-code-heading">
        <span className="edgeever-code-language-label" aria-label={t("notebookSite.language")}>
          {languageLabel}
        </span>
        {normalizedTitle && (
          <TooltipProvider delayDuration={0} skipDelayDuration={0}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  ref={descriptionTextRef}
                  className="edgeever-code-description"
                  tabIndex={descriptionTruncated ? 0 : undefined}
                >
                  {normalizedTitle}
                </span>
              </TooltipTrigger>
              {descriptionTruncated && (
                <TooltipContent side="bottom" className={DESCRIPTION_TOOLTIP_CONTENT_CLASS}>
                  {normalizedTitle}
                </TooltipContent>
              )}
            </Tooltip>
          </TooltipProvider>
        )}
      </div>
    );
  }

  const descriptionLimitReached = titleDraft.length >= MAX_CODE_BLOCK_TITLE_LENGTH;

  return (
    <div className="edgeever-code-heading">
      <CodeBlockLanguageCombobox
        value={languageValue}
        rawLanguage={language}
        label={languageLabel}
        plainTextLabel={plainTextLabel}
        onValueChange={(value) => onLanguageChange?.(value)}
      />
      <TooltipProvider delayDuration={0} skipDelayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <input
              ref={descriptionInputRef}
              className="edgeever-code-description-input"
              type="text"
              value={titleDraft}
              maxLength={MAX_CODE_BLOCK_TITLE_LENGTH}
              placeholder={t("editorToolbar.codeDescriptionPlaceholder")}
              aria-label={t("editorToolbar.codeDescription")}
              aria-describedby={descriptionLimitReached ? descriptionLimitId : undefined}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setTitleDraft(event.target.value)}
              onBlur={commitTitle}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setTitleDraft(normalizedTitle);
                }
              }}
            />
          </TooltipTrigger>
          {descriptionTruncated && titleDraft && (
            <TooltipContent side="bottom" className={DESCRIPTION_TOOLTIP_CONTENT_CLASS}>
              {titleDraft}
            </TooltipContent>
          )}
        </Tooltip>
      </TooltipProvider>
      {descriptionLimitReached && (
        <span
          id={descriptionLimitId}
          className="edgeever-code-description-limit"
          role="status"
          aria-live="polite"
        >
          {t("editorToolbar.codeDescriptionLimitReached", { max: MAX_CODE_BLOCK_TITLE_LENGTH })}
        </span>
      )}
    </div>
  );
};
