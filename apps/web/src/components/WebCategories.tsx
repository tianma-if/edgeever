import { TableSortRules, TableViewTabs } from "./WebCategoryControls";
import type { TableField } from "@edgeever/shared";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { History, Inbox, Star, Table2, X } from "lucide-react";
import { createClientUuid } from "@/lib/client-id";
import { getMemoFilterOptions, type MemoFilterMode, type NotebookMoveOption } from "@/lib/app-helpers";
import { categorySorts, operators, type Category, type Rule } from "@/lib/web-categories";
import { IconTooltip } from "./editor/EditorPaneChrome";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { DropdownMenuCheckboxItem, DropdownMenuItem } from "./ui/dropdown-menu";

export type WebNotesOptions = {
  visible: boolean;
  category: Category;
  categories: Category[];
  setCategories: (items: Category[]) => void;
  selectCategory: (item: Category) => void;
  clearVisits: () => void;
};

const kinds = ["document", "table", "mind-map", "flowchart", "architecture", "whiteboard", "poster", "infographic", "video"];
const input = "min-w-0 rounded-md border border-[var(--workspace-divider)] bg-card px-2 py-1.5 text-sm";
const needsValue = (rule: Rule) => rule.field !== "pinned" && rule.op !== "empty" && rule.op !== "inbox";

export const categoryLabel = (item: Category, t: TFunction) => item.name ?? (item.id === "all" ? t("options.memoFilter.all") : t(`smartNotes.${item.id}`));

export function WebCategories({ fields, options, notebooks, filter, onFilter }: {
  fields: TableField[];
  options: WebNotesOptions;
  notebooks: NotebookMoveOption[];
  filter: MemoFilterMode;
  onFilter: (mode: MemoFilterMode) => void;
}) {
  const { t } = useTranslation();
  const { category, categories, setCategories, selectCategory } = options;
  const [draft, setDraft] = useState<Category>();
  const [rename, setRename] = useState(false);
  const [sortDraft, setSortDraft] = useState<Category>();
  const label = (item: Category) => categoryLabel(item, t);
  const update = (item: Category) => setCategories(categories.map(original => original.id === item.id ? item : original));
  const move = (id: string, index: number) => {
    const items = [...categories];
    const [item] = items.splice(items.findIndex(entry => entry.id === id), 1);
    items.splice(index, 0, item);
    setCategories(items);
  };
  const edit = (item: Category, nameOnly = false) => {
    setRename(nameOnly);
    setDraft(item);
  };
  const changeRule = (index: number, rule: Rule) => {
    if (draft) setDraft({ ...draft, rules: draft.rules.map((old, i) => i === index ? rule : old) });
  };
  const creating = draft && !categories.some(item => item.id === draft.id);
  const hidden = categories.filter(item => item.hidden);
  const visible = categories.filter(item => !item.hidden);
  return <>
    <TableViewTabs items={visible} active={category} label={label} fixed="all" visible={options.visible}
      icon={item => item.id === "recent" ? History : item.id === "pinned" ? Star : item.id === "inbox" ? Inbox : Table2}
      onSelect={selectCategory} onRename={item => item.name && edit(item, true)}
      onMove={(item, target) => move(item.id, categories.indexOf(target))}
      addLabel={t("smartNotes.add")} onAdd={() => edit({ id: createClientUuid(), name: "", rules: [] })}
      menuLabel={t("smartNotes.actions", { name: label(category) })}
      menu={item => {
        const active = item.id === category.id;
        const index = categories.indexOf(item);
        const position = visible.indexOf(item);
        return <>
          {item.id === "all" && categories.filter(entry => !entry.name && entry.id !== "all").map(entry =>
            <DropdownMenuCheckboxItem key={entry.id} checked={!entry.hidden} onCheckedChange={checked => {
              if (!checked && entry.id === category.id) selectCategory(categories[0]);
              update({ ...entry, hidden: !checked });
            }}>
              {entry.hidden ? t("smartNotes.restore", { name: label(entry) }) : label(entry)}
            </DropdownMenuCheckboxItem>)}
          <DropdownMenuItem onSelect={() => setSortDraft(item)}>{t("smartNotes.sortRules")}</DropdownMenuItem>
          {item.name && <>
            <DropdownMenuItem onSelect={() => edit(item)}>{t("smartNotes.edit")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => edit(item, true)}>{t("smartNotes.rename")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => edit({ ...item, id: createClientUuid(), name: t("smartNotes.copyName", { name: item.name }) })}>{t("smartNotes.copy")}</DropdownMenuItem>
          </>}
          {item.id === "recent" && <DropdownMenuItem onSelect={() => { if (window.confirm(t("smartNotes.confirmClear"))) options.clearVisits(); }}>{t("smartNotes.clear")}</DropdownMenuItem>}
          {position > 1 && <DropdownMenuItem onSelect={() => move(item.id, categories.indexOf(visible[position - 1]))}>{t("smartNotes.left")}</DropdownMenuItem>}
          {index > 0 && position < visible.length - 1 && <DropdownMenuItem onSelect={() => move(item.id, categories.indexOf(visible[position + 1]))}>{t("smartNotes.right")}</DropdownMenuItem>}
          {index > 0 && <DropdownMenuItem onSelect={() => {
            if (active) selectCategory(categories[0]);
            if (item.name) setCategories(categories.filter(entry => entry !== item));
            else update({ ...item, hidden: true });
          }}>{t(item.name ? "smartNotes.delete" : "smartNotes.hide")}</DropdownMenuItem>}
          {index > 0 && hidden.map(entry => <DropdownMenuItem key={entry.id} onSelect={() => update({ ...entry, hidden: false })}>
            {t("smartNotes.restore", { name: label(entry) })}
          </DropdownMenuItem>)}
        </>;
      }} />
    {category.name && filter !== (category.filter ?? "all") && <>
      <button className="shrink-0 text-foreground underline" onClick={() => update({ ...category, filter })}>{t("smartNotes.save")}</button>
      <button className="shrink-0" onClick={() => onFilter(category.filter ?? "all")}>{t("smartNotes.reset")}</button>
    </>}
    {sortDraft && <Dialog open onOpenChange={() => setSortDraft(undefined)}>
      <DialogContent aria-describedby={undefined} className="w-[calc(100%-1.5rem)] max-w-2xl p-4 sm:p-6">
        <DialogTitle>{t("smartNotes.sortRules")} · {label(sortDraft)}</DialogTitle>
        <TableSortRules fields={fields} sorts={categorySorts(sortDraft)} readOnly={false}
          setSorts={sorts => setSortDraft({ ...sortDraft, sorts })} />
        <Button onClick={() => { update(sortDraft); setSortDraft(undefined); }}>{t("smartNotes.save")}</Button>
      </DialogContent>
    </Dialog>}
    {draft && <Dialog open onOpenChange={() => setDraft(undefined)}>
      <DialogContent aria-describedby={undefined} className="max-h-[90dvh] grid-cols-1 overflow-auto">
        <DialogTitle>{t(creating ? "smartNotes.add" : rename ? "smartNotes.rename" : "smartNotes.edit")}</DialogTitle>
        <form className="grid min-w-0 gap-4 text-sm" onSubmit={event => {
          event.preventDefault();
          const saved = { ...draft, name: draft.name!.trim(), rules: draft.rules.map(rule => ({ ...rule, value: rule.value.trim() })) };
          if (creating) {
            setCategories([...categories, saved]);
            selectCategory(saved);
          } else {
            update(saved);
            if (saved.id === category.id && draft.filter !== category.filter) onFilter(saved.filter ?? "all");
          }
          setDraft(undefined);
        }}>
          <input autoFocus required className={input} aria-label={t("smartNotes.categoryName")} placeholder={t("smartNotes.categoryName")}
            value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} />
          {!rename && <>
            <select className={input} aria-label={t("smartNotes.match")} value={draft.any ? "any" : "every"}
              onChange={event => setDraft({ ...draft, any: event.target.value === "any" })}>
              <option value="every">{t("smartNotes.every")}</option><option value="any">{t("smartNotes.any")}</option>
            </select>
            {draft.rules.map((rule, i) => <div key={i} className="flex min-w-0 flex-wrap items-center gap-1">
              <select className={input} aria-label={t("smartNotes.field")} value={rule.field} onChange={event => {
                const field = event.target.value as Rule["field"];
                changeRule(i, { field, op: operators[field][0], value: "" });
              }}>
                {Object.keys(operators).map(field => <option key={field} value={field}>{t(`smartNotes.${field}`)}</option>)}
              </select>
              <select className={input} aria-label={t("smartNotes.operator")} value={rule.op} onChange={event => changeRule(i, { ...rule, op: event.target.value })}>
                {operators[rule.field].map(op => <option key={op} value={op}>{t(op === "empty" ? "smartNotes.noTags" : `smartNotes.${op}`)}</option>)}
              </select>
              {needsValue(rule) && (rule.field === "notebook" || rule.field === "kind"
                ? <select required className={input + " flex-1"} aria-label={t("smartNotes.value")} value={rule.value} onChange={event => changeRule(i, { ...rule, value: event.target.value })}>
                    <option value="" disabled>{t("smartNotes.value")}</option>
                    {rule.field === "kind" ? kinds.map(kind => <option key={kind} value={kind}>{t(`smartNotes.${kind}`)}</option>)
                      : notebooks.map(book => <option key={book.id} value={book.id}>{book.selectLabel}</option>)}
                  </select>
                : <input required className={input + " w-24 flex-1"} aria-label={t("smartNotes.value")} value={rule.value} onChange={event => changeRule(i, { ...rule, value: event.target.value })} />)}
              <IconTooltip label={t("smartNotes.removeRule")}><button type="button" aria-label={t("smartNotes.removeRule")} onClick={() => setDraft({ ...draft, rules: draft.rules.filter((_, j) => i !== j) })}><X className="h-4 w-4" /></button></IconTooltip>
            </div>)}
            <button type="button" className="text-left text-foreground underline" onClick={() => setDraft({ ...draft, rules: [...draft.rules, { field: "notebook", op: "belongs", value: "" }] })}>＋ {t("smartNotes.addRule")}</button>
            <label className="flex items-center justify-between">{t("smartNotes.filter")}
              <select className={input} value={draft.filter ?? "all"} onChange={event => setDraft({ ...draft, filter: event.target.value as MemoFilterMode })}>
                {getMemoFilterOptions(t).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <div>{t("smartNotes.sort")}</div>
            <TableSortRules fields={fields} readOnly={false} sorts={categorySorts(draft)}
              setSorts={sorts => setDraft({ ...draft, sorts })} />
          </>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setDraft(undefined)}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={!draft.name?.trim() || !draft.rules.length || draft.rules.some(rule => needsValue(rule) && !rule.value.trim())}>
              {t(creating ? "smartNotes.create" : "smartNotes.save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>}
  </>;
}
