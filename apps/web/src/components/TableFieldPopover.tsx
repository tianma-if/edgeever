import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, Layers, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  calculationFields, eligibleSummaryTypesForField, getTableViews, getTableViewColumns,
  isGroupableTableFieldType, removeTableField, saveTableViews, TABLE_FIELD_TYPES,
  tableViewLayoutRequiredFieldIds, updateTableField, type NamedTableView, type TableField,
  type TableSummaryType, type TableViewGroup,
} from "@edgeever/shared";
import { useMedia } from "react-use";
import { Button } from "./ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Input } from "./ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "./ui/popover";
import { columnActions, type ColumnAction } from "./TableColumnMenu";
import { TABLE_FIELD_ICONS, TableFieldEditor, type EditorType, type TableFieldEditorProps } from "./TableFieldEditor";

export type FieldAnchor = Pick<DOMRect, "x" | "y" | "width" | "height">;
type Panel = "types" | "settings";
type Props = Pick<TableFieldEditorProps, "document" | "commit"> & {
  anchor: FieldAnchor;
  close: () => void;
  title: string;
  menu?: {
    fields: TableField[];
    view: NamedTableView;
    summary: boolean;
    disabled: Partial<Record<ColumnAction, boolean>>;
    run: (action: ColumnAction) => void;
    summarize: (kind: TableSummaryType) => void;
    group: (group: TableViewGroup | undefined) => void;
  };
};

const itemClass = "h-8 w-full justify-start gap-2.5 px-2 text-[13px] font-normal hover:bg-muted";
const advanced: EditorType[] = ["formula", "link", "lookup"];

export function TableFieldPopover({ document, commit, anchor, close, title, menu }: Props) {
  const { t } = useTranslation();
  const field = menu?.fields[0];
  const multiple = (menu?.fields.length ?? 0) > 1;
  const computed = !!field && Object.hasOwn(document.computed ?? {}, field.id);
  const currentType = computed ? "formula" : field?.type ?? "text";
  const [type, setType] = useState<EditorType>(currentType);
  const [name, setName] = useState(field?.name ?? "");
  const [panel, setPanel] = useState<Panel>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const touch = useMedia("(pointer: coarse)");
  const compact = useMedia("(max-width: 56rem)");
  const compactFormula = useMedia("(max-width: 82rem)");
  const dismissPanel = () => {
    setPanel(undefined);
    if (field) setType(currentType);
  };
  const input = useRef<HTMLInputElement>(null);
  const hover = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelHover = () => clearTimeout(hover.current);
  useEffect(() => () => clearTimeout(hover.current), []);
  const dirty = !!field && name.trim() !== field.name;
  const typeLocked = !!field && !computed && (calculationFields(document).has(field.id)
    || document.fields.some(f => f.lookup?.relationFieldId === field.id)
    || getTableViews(document).some(view => tableViewLayoutRequiredFieldIds(view.layout).includes(field.id)));
  const Icon = TABLE_FIELD_ICONS[type];
  const label = (value: EditorType) => value === "formula" ? t("calculations.textMode")
    : value === "datetime" ? t("calculations.datetime") : t("structuredTable.types." + value);
  const perform = async (build: () => ReturnType<typeof updateTableField>, dismiss = true) => {
    if (saving) return;
    setSaving(true);
    try {
      if (await commit(build()) && dismiss) close();
    } catch (failure) {
      setError(String(failure));
    } finally { setSaving(false); }
  };
  const rename = (dismiss: boolean) => {
    if (!field || !dirty) { if (dismiss) close(); return; }
    const trimmed = name.trim();
    if (!trimmed || document.fields.some(f => f.id !== field.id && f.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
      setError(t("calculations.uniqueName"));
      input.current?.focus();
      return;
    }
    void perform(() => updateTableField(document, field.id, { name: trimmed }), dismiss);
  };

  const sub = (id: Panel, text: string, icon: ReactNode, content: ReactNode, disabled = false) => (
    <Popover open={panel === id} onOpenChange={open => { if (open) setPanel(id); else dismissPanel(); }}>
      <PopoverAnchor asChild>
        <Button type="button" variant="ghost" className={itemClass} disabled={disabled || saving}
          aria-expanded={panel === id} aria-haspopup="dialog"
          onPointerEnter={e => {
            cancelHover();
            if (e.pointerType === "mouse" && !dirty && panel !== "settings") {
              hover.current = setTimeout(() => setPanel(id), 220);
            }
          }}
          onPointerLeave={cancelHover}
          onClick={() => { cancelHover(); setPanel(id); }}
          onKeyDown={event => { if (event.key === "ArrowRight") setPanel(id); }}>
          {icon}<span className="truncate">{text}</span><ChevronRight className="ml-auto size-3.5" />
        </Button>
      </PopoverAnchor>
      <PopoverContent side={compact || (id === "settings" && type === "formula" && compactFormula) ? "bottom" : "right"} align="start" sideOffset={6} aria-label={text}
        className={id === "types" ? "w-60 max-w-[calc(100vw-1rem)] p-0" :
          "w-[min(19rem,calc(100vw-1rem))] space-y-2 p-3 data-[formula=true]:w-[min(32rem,calc(100vw-1rem))]"}
        data-formula={type === "formula"}
        onOpenAutoFocus={event => { if (touch) event.preventDefault(); }}
        onCloseAutoFocus={event => event.preventDefault()}
        onEscapeKeyDown={event => { event.preventDefault(); dismissPanel(); if (!touch) input.current?.focus(); }}>
        {content}
      </PopoverContent>
    </Popover>
  );

  const typeList = <Command>
    <CommandInput placeholder={t("structuredTable.fieldPanel.search")} />
    <CommandList>
      <CommandEmpty>{t("structuredTable.noOptionsFound")}</CommandEmpty>
      {[false, true].map(extra => <CommandGroup key={String(extra)}
        heading={t(extra ? "structuredTable.fieldPanel.advanced" : "structuredTable.fieldPanel.basic")}>
        {[...TABLE_FIELD_TYPES, "formula" as const].filter(item => advanced.includes(item) === extra).map(item => {
          const TypeIcon = TABLE_FIELD_ICONS[item];
          return <CommandItem key={item} value={item} keywords={[label(item)]} disabled={!!field?.page && item === "formula"}
            onSelect={() => {
              setType(item);
              setPanel(field ? "settings" : undefined);
              if (!field && !touch) input.current?.focus();
            }}>
            <TypeIcon className="mr-2 size-4" />{label(item)}{item === type && <Check className="ml-auto size-4" />}
          </CommandItem>;
        })}
      </CommandGroup>)}
    </CommandList>
  </Command>;
  const editor = <TableFieldEditor key={type} document={document} field={field} embedded={{ name, type }} commit={commit} close={close} />;
  const action = (key: ColumnAction) => {
    if (!field || !menu) return null;
    const ActionIcon = columnActions[key];
    const inactive = menu.disabled[key];
    if (inactive && ["unsort", "unfreeze", "freeze", "reset"].includes(key)) return null;
    return <Button type="button" variant="ghost" key={key} disabled={inactive || saving}
      className={itemClass + (key === "remove" ? " text-destructive hover:text-destructive" : "")}
      onClick={() => menu.run(key)}>
      <ActionIcon className="size-4" /><span className="truncate">{t("structuredTable.columnMenu." + key, { name: field.name })}</span>
    </Button>;
  };
  const batch = () => {
    if (!menu) return null;
    const ids = new Set(menu.fields.map(f => f.id));
    const views = getTableViews(document);
    const columns = getTableViewColumns(document.fields, menu.view);
    const canHide = columns.some(c => !c.hidden && !ids.has(c.fieldId));
    const bound = calculationFields(document);
    const canRemove = document.fields.length > ids.size && !menu.fields.some(f => bound.has(f.id)
      || views.some(view => tableViewLayoutRequiredFieldIds(view.layout).includes(f.id)))
      && !document.fields.some(f => f.lookup && !ids.has(f.id) && ids.has(f.lookup.relationFieldId));
    return <>
      <div className="truncate px-2 py-1 text-xs text-muted-foreground">{menu.fields.map(f => f.name).join(", ")}</div>
      <Button variant="ghost" className={itemClass} disabled={!canHide || saving} onClick={() => void perform(() =>
        saveTableViews(document, views.map(view => view.id !== menu.view.id ? view : { ...view,
          columns: columns.map(c => ids.has(c.fieldId) ? { ...c, hidden: true, freezeEnd: false } : c),
        })))}>{t("structuredTable.fieldPanel.hide", { count: ids.size })}</Button>
      <Button variant="ghost" className={itemClass + " text-destructive"} disabled={!canRemove || saving} onClick={() => {
        if (window.confirm(t("structuredTable.columnMenu.confirm", { name: menu.fields.map(f => f.name).join(", ") }))) {
          void perform(() => [...menu.fields].sort((a,b) => Number(!!b.lookup) - Number(!!a.lookup))
            .reduce((next, f) => removeTableField(next, f.id), document));
        }
      }}>{t("structuredTable.fieldPanel.remove", { count: ids.size })}</Button>
    </>;
  };
  const summary = menu?.summary && field;
  return <Popover open onOpenChange={open => { if (!open && !saving) rename(true); }}>
    <PopoverAnchor virtualRef={{ current: { getBoundingClientRect: () => new DOMRect(anchor.x, anchor.y, anchor.width, anchor.height) } }} />
    <PopoverContent aria-label={title} side={summary ? "top" : "bottom"}
      className={"max-w-[calc(100vw-1rem)] p-1.5 shadow-lg " + (summary || multiple ? "w-52" : field ? "w-64" : type === "formula" ? "w-[32rem]" : "w-72")}
      onOpenAutoFocus={event => { if (input.current) { event.preventDefault(); if (!touch) input.current.select(); } }}
      onEscapeKeyDown={event => { event.preventDefault(); if (!saving) close(); }}
      onKeyDown={event => event.stopPropagation()}>
      {summary ? eligibleSummaryTypesForField(summary).map(kind =>
        <Button type="button" key={kind} size="sm" className={itemClass} variant="ghost" onClick={() => menu.summarize(kind)}>
          {t("structuredTable.summary." + kind)}
          {(menu.view.columns?.find(c => c.fieldId === summary.id)?.summary ?? "none") === kind && <Check className="ml-auto size-4" />}
        </Button>) : multiple ? batch() : <>
        {!field && <div className="px-2 pt-1 text-xs text-muted-foreground">{title}</div>}
        <div className="flex items-center gap-2 p-1.5">
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <Input ref={input} className="h-8 min-w-0 text-sm" value={name} maxLength={80}
            aria-label={t("structuredTable.fieldName")} placeholder={t("structuredTable.fieldName")}
            onChange={event => { setName(event.target.value); setError(""); }}
            onBlur={() => { if (dirty) rename(false); }}
            onKeyDown={event => {
              if (event.key === "Enter" && field && !event.nativeEvent.isComposing) { event.preventDefault(); rename(true); }
            }} />
        </div>
        {field && sub("settings", t("structuredTable.fieldPanel.edit"), <Settings2 className="size-4" />,
          <><div className="flex items-center gap-2 text-sm font-medium"><Icon className="size-4" />{label(type)}</div>{editor}</>)}
        {sub("types", field ? t("structuredTable.fieldPanel.change") : label(type), <Icon className="size-4" />, typeList, typeLocked)}
        {!field ? <div className="space-y-2 p-1.5">{editor}</div> : menu && <>
          <div className="my-1 border-t" />
          {action("asc")}{action("desc")}{action("unsort")}{action("filter")}
          {isGroupableTableFieldType(field.type) && <Button variant="ghost" className={itemClass}
            onClick={() => menu.group(menu.view.groupBy?.fieldId === field.id ? undefined : { fieldId: field.id, direction: "asc" })}>
            <Layers className="size-4" />{t(menu.view.groupBy?.fieldId === field.id ? "structuredTable.group.none" : "structuredTable.group.label")}
          </Button>}
          <div className="my-1 border-t" />
          {action("insertLeft")}{action("insertRight")}{action("copy")}
          <div className="my-1 border-t" />
          {action("fit")}{action("reset")}{action("freeze")}{action("unfreeze")}{action("hide")}
          <div className="my-1 border-t" />
          {action("remove")}
        </>}
      </>}
      {error && <p role="alert" className="p-2 text-xs text-destructive">{error}</p>}
    </PopoverContent>
  </Popover>;
}
