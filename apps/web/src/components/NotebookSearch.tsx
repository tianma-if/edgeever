import { useState } from "react";
import { Notebook as NotebookIcon, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Notebook } from "@edgeever/shared";
import { useNotebookSearch } from "@/lib/notebook-search";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList, COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME } from "./ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";

export function NotebookResults({ results, onSelect }: {
  results: ReturnType<typeof useNotebookSearch>;
  onSelect: (id: string) => void;
}) {
  return results.map(({ id, path }) => (
    <CommandItem key={id} value={`notebook:${id}`} className={COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME} onSelect={() => onSelect(id)}>
      <NotebookIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{path}</span>
    </CommandItem>
  ));
}

export function NotebookSearch({ notebooks, onSelect }: {
  notebooks: Notebook[];
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const results = useNotebookSearch(notebooks, query);
  const label = t("mobileNotebookPicker.searchPlaceholder");
  const toggle = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };
  return (
    <Popover open={open} onOpenChange={toggle}>
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button type="button" aria-label={label} className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2">
                <Search className="h-3.5 w-3.5" />
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <PopoverContent className="w-72" aria-label={label}>
        <Command shouldFilter={false} label={label}>
          <CommandInput autoFocus value={query} onValueChange={setQuery} placeholder={label} />
          <CommandList>
            {query.trim() && <CommandEmpty>{t("mobileNotebookPicker.noSearchResult", { query })}</CommandEmpty>}
            <NotebookResults results={results} onSelect={id => { toggle(false); onSelect(id); }} />
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
