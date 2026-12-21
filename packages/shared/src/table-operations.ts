import {
  isOptionList, DEFAULT_TABLE_VIEW_ID, TABLE_LAYOUT_SCHEMA_VERSION, TABLE_ENGINE_SCHEMA_VERSION,
  TABLE_GALLERY_CARD_SIZES, TABLE_GALLERY_COVER_FITS, TABLE_CHART_TYPES, TABLE_CHART_AGGREGATIONS, TABLE_CHART_DATE_GRANULARITIES,
  tableViewLayoutRequiredFieldIds, type NamedTableView, type TableViewLayout,
} from "./table-view";
import {
  applyTableView, tableDisplayRecord, getTableViewColumns, FIELD_NAME_LIMIT, TABLE_MIN_FIELD_WIDTH,
  addTableField,
  getTableViews,
  saveTableViews,
  addTableRecord,
  removeTableRecord,
  updateTableCells,
  TABLE_RECORD_LIMIT,
  createTableId,
  listTableAttachmentResourceIds,
  parseTableDocument,
  removeTableField,
  serializeTableDocument,
  TABLE_ATTACHMENT_LIMIT,
  TABLE_FIELD_LIMIT,
  TABLE_FIELD_TYPES,
  isSelectLikeFieldType,
  isDateLikeFieldType,
  TABLE_SELECT_COLORS,
  TABLE_OPTION_LIMIT,
  cleanTableSelectOptionColors,
  isTableSelectColor,
  isTableTimestamp,
  updateTableField,
  setTableHistoryTracking,
  clearTableDocumentHistory,
  setTablePageField,
  clearTableFieldCells,
  calculationFields,
  calculationsRequireEngine,
  checkCalculationTypes,
  evaluateFormula,
  formulaReferencesHistoryField,
  formulaRequiresEngine,
  tableFieldHistory,
  type Formula,
  type TableAttachment,
  type TableDocument,
  type TableField,
  type TableFieldType,
  type TableRule,
  type TableSelectColor,
} from "./table";
import { formatTableFormula, parseTableFormula } from "./table-formula-text";
import { StructuredNoteError, requiredStructuredString as getRequiredString } from "./structured-note-error";


export const validateTableCells = async (
  resolveAttachment: (resourceId: string) => Promise<TableAttachment | null>,
  document: TableDocument,
  value: unknown,
  allowEmpty: boolean,
) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new StructuredNoteError("invalid_params", "cells must be an object keyed by field ID", 400);
  }
  const cells = value as Record<string, unknown>;
  const normalized: Record<string, unknown> = {};
  if (!allowEmpty && Object.keys(cells).length === 0) {
    throw new StructuredNoteError("invalid_params", "cells must include at least one field", 400);
  }
  const fields = new Map(document.fields.map((field) => [field.id, field]));
  for (const [fieldId, cell] of Object.entries(cells)) {
    const field = fields.get(fieldId);
    if (!field) throw new StructuredNoteError("invalid_params", `Unknown table field: ${fieldId}`, 400);
    if (field.type === "lookup") throw new StructuredNoteError("invalid_params", "Lookup fields are read-only", 400);
    if (field.type === "link") {
      if (!Array.isArray(cell) || cell.length > 50 || new Set(cell).size !== cell.length ||
          cell.some(id => typeof id !== "string" || !id.trim() || id.length > 80)) {
        throw new StructuredNoteError("invalid_params", "Expected up to 50 distinct record IDs", 400);
      }
      normalized[fieldId] = cell;
      continue;
    }
    if (field.type === "attachment") {
      if (!Array.isArray(cell) || cell.length > TABLE_ATTACHMENT_LIMIT || cell.some((id) => typeof id !== "string")) {
        throw new StructuredNoteError("invalid_params", `${fieldId} requires an array of up to ${TABLE_ATTACHMENT_LIMIT} resource IDs`, 400);
      }
      if (new Set(cell).size !== cell.length) {
        throw new StructuredNoteError("invalid_params", `${fieldId} contains duplicate resource IDs`, 400);
      }
      const attachments = [];
      for (const resourceId of cell) {
        const resource = await resolveAttachment(resourceId);
        if (!resource) throw new StructuredNoteError("invalid_params", `Attachment resource not found in this memo: ${resourceId}`, 400);
        attachments.push(resource);
      }
      normalized[fieldId] = attachments;
      continue;
    }
    if (field.type === "multiSelect") {
      if (cell === null) {
        normalized[fieldId] = [];
        continue;
      }
      if (!Array.isArray(cell) || cell.length > TABLE_OPTION_LIMIT || cell.some((item) => typeof item !== "string")) {
        throw new StructuredNoteError("invalid_params", `${fieldId} requires an array of option strings`, 400);
      }
      const unique = [...new Set(cell.map((item) => item.trim()).filter(Boolean))];
      if (unique.some((item) => !field.options?.includes(item))) {
        throw new StructuredNoteError("invalid_params", `${fieldId} requires existing options`, 400);
      }
      normalized[fieldId] = unique;
      continue;
    }
    if (field.type === "checkbox") {
      if (typeof cell !== "boolean") throw new StructuredNoteError("invalid_params", `${fieldId} requires a boolean`, 400);
    } else if (field.type === "number") {
      if (cell !== null && (typeof cell !== "number" || !Number.isFinite(cell))) {
        throw new StructuredNoteError("invalid_params", `${fieldId} requires a finite number or null`, 400);
      }
    } else if (cell !== null && (typeof cell !== "string" || cell.length > 2000)) {
      throw new StructuredNoteError("invalid_params", `${fieldId} requires a string of at most 2000 characters or null`, 400);
    }
    if (field.type === "datetime" && cell && !isTableTimestamp(cell)) {
      throw new StructuredNoteError("invalid_params", `${fieldId} requires a timestamp with a time zone`, 400);
    }
    if (field.type === "select" && cell && !field.options?.includes(cell as string)) {
      throw new StructuredNoteError("invalid_params", `${fieldId} requires an existing option`, 400);
    }
    if (field.type === "date" && cell && !/^\d{4}-\d{2}-\d{2}$/.test(cell as string)) {
      throw new StructuredNoteError("invalid_params", `${fieldId} requires YYYY-MM-DD`, 400);
    }
    if (field.type === "url" && cell && !/^https?:\/\//i.test(cell as string)) {
      throw new StructuredNoteError("invalid_params", `${fieldId} requires an http:// or https:// URL`, 400);
    }
    normalized[fieldId] = cell;
  }
  return normalized;
};

const tableObject = (value: unknown, label: string): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new StructuredNoteError("invalid_params", `${label} must be an object`, 400);
  }
  return value as Record<string, unknown>;
};

const tableFieldName = (value: unknown) => {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > 80) {
    throw new StructuredNoteError("invalid_params", "Field name must have 1–80 characters", 400);
  }
  return name;
};

const tableFieldType = (value: unknown): TableFieldType => {
  if (typeof value !== "string" || value === "link" || value === "lookup" || !TABLE_FIELD_TYPES.includes(value as TableFieldType)) {
    throw new StructuredNoteError("invalid_params", "Unsupported table field type", 400);
  }
  return value as TableFieldType;
};

const tableFieldOptions = (value: unknown) => {
  if (!Array.isArray(value) || value.length < 1 || value.length > 40) {
    throw new StructuredNoteError("invalid_params", "Select fields require 1–40 options", 400);
  }
  const options = value.map((option) => tableFieldName(option));
  if (new Set(options.map((option) => option.toLocaleLowerCase())).size !== options.length) {
    throw new StructuredNoteError("invalid_params", "Select options must be unique", 400);
  }
  return options;
};

const tableOptionColors = (value: unknown, options: readonly string[]): Record<string, TableSelectColor> | undefined => {
  const map = tableObject(value, "optionColors");
  const optionSet = new Set(options);
  for (const [option, color] of Object.entries(map)) {
    if (!optionSet.has(option)) {
      throw new StructuredNoteError("invalid_params", `optionColors references unknown option: ${option}`, 400);
    }
    if (!isTableSelectColor(color)) {
      throw new StructuredNoteError("invalid_params", `Unsupported select option color: ${String(color)} (allowed: ${TABLE_SELECT_COLORS.join(", ")})`, 400);
    }
  }
  return cleanTableSelectOptionColors(map, options);
};

export const tableFieldInput = (value: unknown): TableField => {
  const input = tableObject(value, "field");
  if (Object.keys(input).some((key) => !["name", "type", "options", "optionColors", "trackHistory", "autoFillNow"].includes(key))) {
    throw new StructuredNoteError("invalid_params", "field must include only name, type, options, optionColors, trackHistory, or autoFillNow", 400);
  }
  const type = tableFieldType(input.type);
  const selectLike = isSelectLikeFieldType(type);
  const dateLike = isDateLikeFieldType(type);
  if (!selectLike && (input.options !== undefined || input.optionColors !== undefined)) {
    throw new StructuredNoteError("invalid_params", "Only select or multiSelect fields can have options or optionColors", 400);
  }
  if (!dateLike && input.autoFillNow !== undefined) {
    throw new StructuredNoteError("invalid_params", "Only date or datetime fields can have autoFillNow", 400);
  }
  if (input.trackHistory !== undefined && typeof input.trackHistory !== "boolean") {
    throw new StructuredNoteError("invalid_params", "trackHistory must be a boolean", 400);
  }
  if (input.autoFillNow !== undefined && typeof input.autoFillNow !== "boolean") {
    throw new StructuredNoteError("invalid_params", "autoFillNow must be a boolean", 400);
  }
  const options = selectLike ? tableFieldOptions(input.options) : undefined;
  const optionColors = selectLike && input.optionColors !== undefined ? tableOptionColors(input.optionColors, options ?? []) : undefined;
  return {
    id: createTableId("fld"),
    name: tableFieldName(input.name),
    type,
    ...(options ? { options } : {}),
    ...(optionColors ? { optionColors } : {}),
    ...(input.trackHistory !== undefined ? { trackHistory: input.trackHistory } : {}),
    ...(dateLike && input.autoFillNow === true ? { autoFillNow: true } : {}),
  };
};

export const ensureUniqueTableFieldName = (document: TableDocument, name: string, exceptId?: string) => {
  if (document.fields.some((field) => field.id !== exceptId && field.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    throw new StructuredNoteError("invalid_params", `Duplicate table field name: ${name}`, 400);
  }
};

const tableFieldPatch = (current: TableField, value: unknown): Partial<Pick<TableField, "name" | "type" | "options" | "optionColors" | "autoFillNow">> => {
  const changes = tableObject(value, "changes");
  if (!Object.keys(changes).length || Object.keys(changes).some((key) => !["name", "type", "options", "optionColors", "autoFillNow"].includes(key))) {
    throw new StructuredNoteError("invalid_params", "changes must include only name, type, options, optionColors, or autoFillNow", 400);
  }
  const type = changes.type === undefined ? current.type : tableFieldType(changes.type);
  const selectLike = isSelectLikeFieldType(type);
  const dateLike = isDateLikeFieldType(type);
  if (!selectLike && (changes.options !== undefined || changes.optionColors !== undefined)) {
    throw new StructuredNoteError("invalid_params", "Only select or multiSelect fields can have options or optionColors", 400);
  }
  if (!dateLike && changes.autoFillNow !== undefined) {
    throw new StructuredNoteError("invalid_params", "Only date or datetime fields can have autoFillNow", 400);
  }
  if (changes.autoFillNow !== undefined && typeof changes.autoFillNow !== "boolean") {
    throw new StructuredNoteError("invalid_params", "autoFillNow must be a boolean", 400);
  }
  if (selectLike && !isSelectLikeFieldType(current.type) && changes.options === undefined) {
    throw new StructuredNoteError("invalid_params", "Changing to select or multiSelect requires options", 400);
  }
  const nextOptions = selectLike
    ? (changes.options !== undefined ? tableFieldOptions(changes.options) : current.options ?? [])
    : undefined;
  return {
    ...(changes.name === undefined ? {} : { name: tableFieldName(changes.name) }),
    ...(changes.type === undefined ? {} : { type }),
    ...(selectLike && changes.options !== undefined ? { options: nextOptions } : {}),
    ...(selectLike && changes.optionColors !== undefined
      ? { optionColors: tableOptionColors(changes.optionColors, nextOptions ?? []) ?? {} }
      : {}),
    ...(dateLike && changes.autoFillNow !== undefined ? { autoFillNow: changes.autoFillNow } : {}),
  };
};

const validTableValueForField = (field: TableField, value: unknown) => {
  if (value === null || value === "") return true;
  if (field.type === "select") return typeof value === "string" && Boolean(field.options?.includes(value));
  if (field.type === "multiSelect") {
    return Array.isArray(value) && value.every((item) => typeof item === "string" && Boolean(field.options?.includes(item)));
  }
  if (field.type === "date") return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (field.type === "datetime") return isTableTimestamp(value);
  if (field.type === "url") return typeof value === "string" && /^https?:\/\//i.test(value);
  return true;
};

const parseFormulaTextOrThrow = (source: unknown, document: TableDocument): Formula => {
  if (typeof source !== "string" || !source.trim()) {
    throw new StructuredNoteError("invalid_params", "formula must be a non-empty formula string", 400);
  }
  try {
    return parseTableFormula(source, document.functions ?? []);
  } catch (error) {
    throw new StructuredNoteError("invalid_params", error instanceof Error ? error.message : String(error), 400);
  }
};

const parseRuleInput = (value: unknown, document: TableDocument): TableRule => {
  const input = tableObject(value, "rule");
  let trigger: TableRule["trigger"];
  if (input.trigger === "create") {
    trigger = "create";
  } else {
    const triggerObj = tableObject(input.trigger, "rule.trigger");
    const fieldId = getRequiredString(triggerObj.fieldId ?? triggerObj.field, "rule.trigger.fieldId");
    trigger = { field: fieldId };
  }
  const condition = input.condition === undefined
    ? true
    : typeof input.condition === "boolean"
      ? input.condition
      : parseFormulaTextOrThrow(input.condition, document);
  if (input.cascade !== undefined && typeof input.cascade !== "boolean") {
    throw new StructuredNoteError("invalid_params", "rule.cascade must be a boolean", 400);
  }
  if (!Array.isArray(input.actions) || input.actions.length < 1 || input.actions.length > 40) {
    throw new StructuredNoteError("invalid_params", "rule.actions must include 1–40 actions", 400);
  }
  const actions: TableRule["actions"] = input.actions.map((rawAction) => {
    const action = tableObject(rawAction, "rule.action");
    const expr = parseFormulaTextOrThrow(action.formula, document);
    if (action.variable !== undefined) {
      return { variable: getRequiredString(action.variable, "rule.action.variable"), value: expr };
    }
    return { field: getRequiredString(action.fieldId ?? action.field, "rule.action.fieldId"), value: expr };
  });
  return {
    ...(input.cascade ? { cascade: true } : {}),
    trigger,
    condition,
    actions,
  };
};

export const formatTableRuleSummary = (rule: TableRule, index: number) => ({
  index,
  trigger: rule.trigger === "create" ? "create" : { fieldId: rule.trigger.field },
  ...(rule.cascade ? { cascade: true } : {}),
  condition: formatTableFormula(rule.condition),
  actions: rule.actions.map((action) => "variable" in action
    ? { variable: action.variable, formula: formatTableFormula(action.value) }
    : { fieldId: action.field, formula: formatTableFormula(action.value) }),
});

export const inferFormulaResultType = (
  fields: TableField[],
  fieldId: string,
  expression: Formula,
  preferredType?: TableFieldType,
): TableFieldType => {
  const candidates: TableFieldType[] = ["number", "checkbox", "datetime", "date", "text"];
  if (preferredType && (preferredType === "select" || preferredType === "url")) candidates.unshift(preferredType);
  const formulaFields = fields.filter((field) => field.id === fieldId || field.type !== "attachment");
  for (const candidate of candidates) {
    try {
      checkCalculationTypes(
        formulaFields.map((field) => field.id === fieldId ? { ...field, type: candidate } : field),
        { [fieldId]: expression },
        [],
      );
      return candidate;
    } catch { /* try next compatible result type */ }
  }
  return "text";
};

const wrapCalculationError = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (error) {
    if (error instanceof StructuredNoteError) throw error;
    throw new StructuredNoteError("invalid_params", error instanceof Error ? error.message : String(error), 400);
  }
};

// Workers have no browser font metrics. Estimate each line at the grid's 14px font size.
function estimateColumnWidth(document: TableDocument, view: NamedTableView, field: TableField) {
  function measure(line: string) {
    let pixels = 0;
    for (const char of line) pixels += char.charCodeAt(0) > 255 ? 14 : 8;
    return pixels;
  }
  let width = measure(field.name) + 64;
  for (const row of applyTableView(document, document.computed ? document.records.map(row => tableDisplayRecord(document, row)) : document.records, view)) {
    const value = row.cells[field.id];
    const text = Array.isArray(value) ? value.map(item => typeof item === "string" ? item : item.filename).join(", ") : String(value ?? "");
    for (const line of text.split("\n")) {
      width = Math.max(width, measure(line) + (field.type === "text" ? 44 : 80));
      if (width >= 600) return 600;
    }
  }
  return Math.max(TABLE_MIN_FIELD_WIDTH, Math.min(width, 600));
}

function applyGridOperation(document: TableDocument, item: Record<string, unknown>): TableDocument {
  const views = getTableViews(document);
  const view = item.viewId === undefined ? views[0] : views.find(v => v.id === item.viewId);
  if (!view) throw new StructuredNoteError("not_found", "Table view not found", 404);
  const columns = getTableViewColumns(document.fields, view).map(column => ({ ...column }));
  const updated = { ...view };
  const indexOf = (id: unknown) => {
    const index = columns.findIndex(column => column.fieldId === id);
    if (index < 0) throw new StructuredNoteError("invalid_params", "Expected an existing field ID", 400);
    return index;
  };
  let next = document;
  if (item.op === "update_view_layout") {
    if (!["width", "hidden", "summary", "freezeThrough", "rowHeight", "groupBy", "match", "filters", "sorts"].some(key => item[key] !== undefined)) {
      throw new StructuredNoteError("invalid_params", "Specify at least one layout change", 400);
    }
    if (item.width !== undefined || item.hidden !== undefined || item.summary !== undefined) {
      const column = columns[indexOf(item.fieldId)]!;
      if (item.width === null) delete column.width;
      else if (item.width !== undefined) column.width = item.width as number;
      if (item.hidden !== undefined) {
        column.hidden = item.hidden as boolean;
        if (column.hidden) delete column.freezeEnd;
      }
      if (item.summary === null || item.summary === "none") delete column.summary;
      else if (item.summary !== undefined) column.summary = item.summary as NonNullable<NamedTableView["columns"]>[number]["summary"];
      updated.columns = columns;
    }
    if (item.groupBy === null) delete updated.groupBy;
    else if (item.groupBy !== undefined) updated.groupBy = item.groupBy as NamedTableView["groupBy"];
    if (item.freezeThrough !== undefined) {
      for (const column of columns) delete column.freezeEnd;
      if (item.freezeThrough !== null) columns[indexOf(item.freezeThrough)]!.freezeEnd = true;
      updated.columns = columns;
    }
    // saveTableViews validates every supplied property against the existing field types.
    if (item.rowHeight !== undefined) updated.rowHeight = item.rowHeight as NamedTableView["rowHeight"];
    if (item.match !== undefined) updated.match = item.match as NamedTableView["match"];
    if (item.filters !== undefined) updated.filters = item.filters as NamedTableView["filters"];
    if (item.sorts !== undefined) updated.sorts = item.sorts as NamedTableView["sorts"];
  } else if (item.op === "auto_fit_column") {
    const column = columns[indexOf(item.fieldId)]!;
    const field = document.fields.find(field => field.id === column.fieldId)!;
    column.width = estimateColumnWidth(document, view, field);
    updated.columns = columns;
  } else {
    if (item.position !== undefined && item.position !== "left" && item.position !== "right") {
      throw new StructuredNoteError("invalid_params", "position must be left or right", 400);
    }
    if (item.op === "move_field") {
      const [column] = columns.splice(indexOf(item.fieldId), 1);
      columns.splice(indexOf(item.targetFieldId) + Number(item.position !== "left"), 0, column!);
    } else {
      if (document.fields.length >= TABLE_FIELD_LIMIT) throw new StructuredNoteError("table_field_limit", "Table field limit reached", 409);
      const duplicate = item.op === "duplicate_field";
      const anchor = indexOf(duplicate ? item.fieldId : item.targetFieldId);
      let field: TableField;
      if (duplicate) {
        const source = document.fields.find(field => field.id === item.fieldId)!;
        let name = "";
        if (item.name !== undefined) name = tableFieldName(item.name);
        else {
          for (let n = 1; ; n++) {
            const suffix = n === 1 ? " copy" : " copy " + n;
            name = source.name.slice(0, FIELD_NAME_LIMIT - suffix.length) + suffix;
            if (!document.fields.some(f => f.name.toLocaleLowerCase() === name.toLocaleLowerCase())) break;
          }
        }
        field = { ...source, id: createTableId("fld"), name, page: undefined };
      } else field = tableFieldInput(item.field);
      ensureUniqueTableFieldName(document, field.name);
      next = addTableField(document, field);
      if (!duplicate && (field.trackHistory !== undefined || next.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION)) {
        next = wrapCalculationError(() => setTableHistoryTracking(next, field.id, field.trackHistory ?? true));
      }
      if (duplicate) {
        const sourceId = columns[anchor]!.fieldId;
        if (Object.hasOwn(document.computed ?? {}, sourceId)) {
          next.computed = { ...document.computed, [field.id]: document.computed![sourceId]! };
        } else {
          for (const row of next.records) row.cells[field.id] = row.cells[sourceId] ?? null;
        }
      }
      columns.splice(anchor + Number(item.position !== "left"), 0, { fieldId: field.id });
    }
    updated.columns = columns;
  }
  try {
    return saveTableViews(next, views.map(v => v.id === view.id ? updated : v));
  } catch {
    throw new StructuredNoteError("invalid_params", "Invalid table layout, sort or filter. Keep at least one column visible.", 400);
  }
}

export const applyTableSchemaOperations = (document: TableDocument, value: unknown) => {
  if (!Array.isArray(value) || value.length < 1 || value.length > 40) {
    throw new StructuredNoteError("invalid_params", "operations must include 1–40 changes", 400);
  }
  let next = document;
  for (const valueItem of value) {
    const item = tableObject(valueItem, "operation");
    if (item.op === "duplicate_field" || item.op === "insert_field" || item.op === "move_field"
      || item.op === "auto_fit_column" || item.op === "update_view_layout") {
      next = applyGridOperation(next, item);
    } else if (item.op === "add_timestamp_rule") {
      const field = next.fields.find(f => f.id === item.fieldId);
      const target = next.fields.find(f => f.id === item.targetFieldId);
      const matches = item.values === undefined ? [getRequiredString(item.value, "value")] : item.values;
      if (field?.type !== "select" || !isOptionList(matches) || !matches.every(value => field.options?.includes(value)) || target?.type !== "datetime"
        || [field, target].some(f => Object.hasOwn(next.computed ?? {}, f.id))) {
        throw new StructuredNoteError("invalid_params", "Expected a stored select option and a writable datetime target", 400);
      }
      const rule = {
        trigger: { field: field.id },
        condition: matches.length === 1 ? { op: "eq" as const, left: { field: field.id }, right: matches[0]! }
          : { op: "in" as const, value: { field: field.id }, values: matches },
        actions: [{ field: target.id, value: { triggerTime: true as const } }],
      };
      const rules = next.rules ?? [];
      if (!rules.some(existing => JSON.stringify(existing) === JSON.stringify(rule))) {
        next = { ...next, views: getTableViews(next), rules: [...rules, rule],
          schemaVersion: matches.length > 1 || next.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION };
      }
    } else if (item.op === "set_formula") {
      const expression = parseFormulaTextOrThrow(item.formula, next);
      const existingId = item.fieldId === undefined ? null : getRequiredString(item.fieldId, "fieldId");
      let targetId: string;
      let working = next;
      if (existingId === null) {
        if (working.fields.length >= TABLE_FIELD_LIMIT) throw new StructuredNoteError("table_field_limit", "Table field limit reached", 409);
        const name = tableFieldName(item.name);
        ensureUniqueTableFieldName(working, name);
        targetId = createTableId("fld");
        const inferred = inferFormulaResultType([...working.fields, { id: targetId, name, type: "text" }], targetId, expression);
        working = addTableField(working, { id: targetId, name, type: inferred });
      } else {
        targetId = existingId;
        const current = working.fields.find((field) => field.id === targetId);
        if (!current) throw new StructuredNoteError("not_found", `Table field not found: ${targetId}`, 404);
        if (current.page) throw new StructuredNoteError("invalid_params", "Row note title columns cannot be formulas", 400);
        const wasFormula = Object.hasOwn(working.computed ?? {}, targetId);
        const otherComputed = { ...working.computed };
        delete otherComputed[targetId];
        const boundByOthers = calculationFields({ ...working, computed: otherComputed }).has(targetId)
          || getTableViews(working).some((view) => tableViewLayoutRequiredFieldIds(view.layout).includes(targetId));
        if (!wasFormula && boundByOthers) {
          throw new StructuredNoteError("invalid_params", `Field is used by a view layout, formula, or automation: ${current.name}`, 400);
        }
        const nextName = item.name === undefined ? current.name : tableFieldName(item.name);
        if (nextName !== current.name) ensureUniqueTableFieldName(working, nextName, targetId);
        const inferred = !boundByOthers
          ? inferFormulaResultType(working.fields, targetId, expression, current.type)
          : current.type;
        if (inferred !== current.type || nextName !== current.name) {
          const base = { ...working, computed: otherComputed };
          working = wrapCalculationError(() => updateTableField(base, targetId, { name: nextName, type: inferred }));
        }
        if (!wasFormula) working = clearTableFieldCells(working, targetId);
        const targetField = working.fields.find((field) => field.id === targetId);
        if (targetField?.trackHistory || targetField?.autoFillNow) {
          working = {
            ...working,
            fields: working.fields.map((field) => {
              if (field.id !== targetId) return field;
              const { trackHistory: _removed, autoFillNow: _removedAutoFill, ...rest } = field;
              return rest;
            }),
          };
        }
      }
      const nextComputed = { ...working.computed, [targetId]: expression };
      const formulaFields = working.fields.filter((field) => field.type !== "attachment");
      wrapCalculationError(() => {
        checkCalculationTypes(formulaFields, nextComputed, working.rules ?? []);
        for (const row of working.records) evaluateFormula({ field: targetId }, row, nextComputed, undefined, working.history);
      });
      const needsEngine = working.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION || formulaRequiresEngine(expression);
      next = {
        ...working,
        views: getTableViews(working),
        computed: nextComputed,
        schemaVersion: needsEngine ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION,
        ...(needsEngine && !working.history ? { history: { events: [], deleted: [] } } : {}),
      };
    } else if (item.op === "remove_formula") {
      const fieldId = getRequiredString(item.fieldId, "fieldId");
      const current = next.fields.find((field) => field.id === fieldId);
      if (!current) throw new StructuredNoteError("not_found", `Table field not found: ${fieldId}`, 404);
      if (!Object.hasOwn(next.computed ?? {}, fieldId)) {
        throw new StructuredNoteError("invalid_params", `Field is not a formula column: ${fieldId}`, 400);
      }
      const targetType = item.type === undefined ? current.type : tableFieldType(item.type);
      const selectLike = isSelectLikeFieldType(targetType);
      if (!selectLike && item.options !== undefined) {
        throw new StructuredNoteError("invalid_params", "Only select or multiSelect fields can have options", 400);
      }
      if (selectLike && !isSelectLikeFieldType(current.type) && item.options === undefined) {
        throw new StructuredNoteError("invalid_params", "Changing to select or multiSelect requires options", 400);
      }
      const nextComputed = { ...next.computed };
      delete nextComputed[fieldId];
      const base: TableDocument = { ...next, computed: nextComputed };
      if ((targetType === "attachment" || targetType === "multiSelect") && calculationFields(base).has(fieldId)) {
        throw new StructuredNoteError("invalid_params", "Field is referenced by another formula or automation and cannot be changed to this type", 400);
      }
      const patch = {
        type: targetType,
        ...(selectLike && item.options !== undefined ? { options: tableFieldOptions(item.options) } : {}),
      };
      let updated = wrapCalculationError(() => clearTableFieldCells(updateTableField(base, fieldId, patch), fieldId));
      wrapCalculationError(() => checkCalculationTypes(updated.fields.filter((f) => f.type !== "attachment"), updated.computed ?? {}, updated.rules ?? []));
      if (updated.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION) {
        updated = {
          ...updated,
          fields: updated.fields.map((field) => field.id === fieldId ? { ...field, trackHistory: true } : field),
        };
      }
      next = updated;
    } else if (item.op === "add_rule") {
      const rule = parseRuleInput(item.rule, next);
      const nextRules = [...(next.rules ?? []), rule];
      wrapCalculationError(() => checkCalculationTypes(next.fields.filter((f) => f.type !== "attachment"), next.computed ?? {}, nextRules));
      const needsEngine = next.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION || calculationsRequireEngine({ computed: next.computed, rules: nextRules });
      next = {
        ...next,
        views: getTableViews(next),
        rules: nextRules,
        schemaVersion: needsEngine ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION,
        ...(needsEngine && !next.history ? { history: { events: [], deleted: [] } } : {}),
      };
    } else if (item.op === "update_rule") {
      const index = item.ruleIndex;
      const rules = next.rules ?? [];
      if (!Number.isSafeInteger(index) || (index as number) < 0 || (index as number) >= rules.length) {
        throw new StructuredNoteError("not_found", `Automation rule index out of range: ${String(index)}`, 404);
      }
      const rule = parseRuleInput(item.rule, next);
      const nextRules = rules.map((existing, i) => i === index ? rule : existing);
      wrapCalculationError(() => checkCalculationTypes(next.fields.filter((f) => f.type !== "attachment"), next.computed ?? {}, nextRules));
      const needsEngine = next.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION || calculationsRequireEngine({ computed: next.computed, rules: nextRules });
      next = {
        ...next,
        views: getTableViews(next),
        rules: nextRules,
        schemaVersion: needsEngine ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION,
        ...(needsEngine && !next.history ? { history: { events: [], deleted: [] } } : {}),
      };
    } else if (item.op === "remove_rule") {
      const index = item.ruleIndex;
      const rules = next.rules ?? [];
      if (!Number.isSafeInteger(index) || (index as number) < 0 || (index as number) >= rules.length) {
        throw new StructuredNoteError("not_found", `Automation rule index out of range: ${String(index)}`, 404);
      }
      next = { ...next, rules: rules.filter((_, i) => i !== index) };
    } else if (item.op === "set_track_history") {
      const fieldId = getRequiredString(item.fieldId, "fieldId");
      if (typeof item.enabled !== "boolean") throw new StructuredNoteError("invalid_params", "enabled must be a boolean", 400);
      if (!next.fields.some((field) => field.id === fieldId)) {
        throw new StructuredNoteError("not_found", `Table field not found: ${fieldId}`, 404);
      }
      next = wrapCalculationError(() => setTableHistoryTracking(next, fieldId, item.enabled as boolean));
    } else if (item.op === "clear_history") {
      const history = next.history ?? { events: [], deleted: [] };
      let eventIds: string[];
      if (item.eventIds !== undefined) {
        if (!Array.isArray(item.eventIds) || !item.eventIds.length || !item.eventIds.every((id) => typeof id === "string" && id.length > 0)) {
          throw new StructuredNoteError("invalid_params", "eventIds must be a non-empty array of strings", 400);
        }
        eventIds = item.eventIds;
      } else {
        const recordId = getRequiredString(item.recordId, "recordId");
        const fieldId = item.fieldId === undefined ? undefined : getRequiredString(item.fieldId, "fieldId");
        const targetFields = fieldId
          ? [fieldId]
          : [...new Set(history.events.filter((event) => event.recordId === recordId).map((event) => event.fieldId))];
        eventIds = targetFields.flatMap((id) => tableFieldHistory(history, recordId, id).map((event) => event.id));
      }
      if (eventIds.length) {
        next = wrapCalculationError(() => clearTableDocumentHistory(next, eventIds));
      }
    } else if (item.op === "set_page_field") {
      if (item.fieldId !== null && typeof item.fieldId !== "string") {
        throw new StructuredNoteError("invalid_params", "fieldId must be a text field ID or null", 400);
      }
      const pageFieldId: string | null = item.fieldId;
      if (pageFieldId !== null) {
        const target = next.fields.find((field) => field.id === pageFieldId);
        if (!target) throw new StructuredNoteError("not_found", `Table field not found: ${pageFieldId}`, 404);
        if (target.type !== "text") throw new StructuredNoteError("invalid_params", "Row note title field must be a text field", 400);
      }
      next = wrapCalculationError(() => setTablePageField(next, pageFieldId));
    } else if (item.op === "upsert_view") {
      const rawView = tableObject(item.view, "view");
      const views = getTableViews(next);
      const viewId = rawView.id === undefined ? createTableId("view") : getRequiredString(rawView.id, "view.id");
      const existing = views.find((v) => v.id === viewId);
      const name = rawView.name === undefined
        ? (existing?.name ?? "")
        : (typeof rawView.name === "string" ? rawView.name.trim() : "");
      if (!name && viewId !== DEFAULT_TABLE_VIEW_ID) {
        throw new StructuredNoteError("invalid_params", "Non-default views require a non-empty name", 400);
      }
      const match = rawView.match === undefined ? (existing?.match ?? "all") : rawView.match;
      if (match !== "all" && match !== "any") throw new StructuredNoteError("invalid_params", "view.match must be 'all' or 'any'", 400);
      const filters = rawView.filters === undefined ? (existing?.filters ?? []) : rawView.filters;
      const sorts = rawView.sorts === undefined ? (existing?.sorts ?? []) : rawView.sorts;
      let layout: TableViewLayout | undefined = existing?.layout;
      if (rawView.layout === null) {
        layout = undefined;
      } else if (rawView.layout !== undefined) {
        const rawLayout = tableObject(rawView.layout, "view.layout");
        if (rawLayout.type === "board" || rawLayout.type === "calendar") {
          const fieldId = getRequiredString(rawLayout.fieldId, "view.layout.fieldId");
          layout = { type: rawLayout.type, fieldId };
        } else if (rawLayout.type === "list") {
          layout = { type: "list" };
        } else if (rawLayout.type === "gallery") {
          const galleryLayout: Extract<TableViewLayout, { type: "gallery" }> = { type: "gallery" };
          if (rawLayout.coverFieldId !== undefined && rawLayout.coverFieldId !== null) {
            galleryLayout.coverFieldId = getRequiredString(rawLayout.coverFieldId, "view.layout.coverFieldId");
          }
          if (rawLayout.cardSize !== undefined) {
            const cardSize = TABLE_GALLERY_CARD_SIZES.find((size) => size === rawLayout.cardSize);
            if (!cardSize) throw new StructuredNoteError("invalid_params", "view.layout.cardSize must be 'small', 'medium', or 'large'", 400);
            galleryLayout.cardSize = cardSize;
          }
          if (rawLayout.coverFit !== undefined) {
            const coverFit = TABLE_GALLERY_COVER_FITS.find((fit) => fit === rawLayout.coverFit);
            if (!coverFit) throw new StructuredNoteError("invalid_params", "view.layout.coverFit must be 'cover' or 'contain'", 400);
            galleryLayout.coverFit = coverFit;
          }
          layout = galleryLayout;
        } else if (rawLayout.type === "chart") {
          const chartType = TABLE_CHART_TYPES.find((kind) => kind === rawLayout.chartType);
          if (!chartType) throw new StructuredNoteError("invalid_params", "view.layout.chartType must be 'bar', 'line', or 'donut'", 400);
          const groupFieldId = getRequiredString(rawLayout.groupFieldId, "view.layout.groupFieldId");
          const aggregation = TABLE_CHART_AGGREGATIONS.find((agg) => agg === rawLayout.aggregation);
          if (!aggregation) throw new StructuredNoteError("invalid_params", "view.layout.aggregation must be 'count', 'sum', or 'avg'", 400);
          const chartLayout: Extract<TableViewLayout, { type: "chart" }> = {
            type: "chart",
            chartType,
            groupFieldId,
            aggregation,
          };
          if (rawLayout.valueFieldId !== undefined && rawLayout.valueFieldId !== null) {
            chartLayout.valueFieldId = getRequiredString(rawLayout.valueFieldId, "view.layout.valueFieldId");
          }
          if (rawLayout.dateGranularity !== undefined && rawLayout.dateGranularity !== null) {
            const dateGranularity = TABLE_CHART_DATE_GRANULARITIES.find((unit) => unit === rawLayout.dateGranularity);
            if (!dateGranularity) throw new StructuredNoteError("invalid_params", "view.layout.dateGranularity must be 'day', 'week', or 'month'", 400);
            chartLayout.dateGranularity = dateGranularity;
          }
          layout = chartLayout;
        } else {
          throw new StructuredNoteError("invalid_params", "view.layout.type must be 'board', 'calendar', 'gallery', 'list', or 'chart'", 400);
        }
      }
      const candidate: NamedTableView = {
        id: viewId,
        name,
        match,
        rowHeight: rawView.rowHeight === undefined ? existing?.rowHeight : rawView.rowHeight as NamedTableView["rowHeight"],
        columns: rawView.columns === undefined ? existing?.columns : rawView.columns as NamedTableView["columns"],
        ...(rawView.groupBy === null ? {} : rawView.groupBy !== undefined ? { groupBy: rawView.groupBy as NamedTableView["groupBy"] } : existing?.groupBy ? { groupBy: existing.groupBy } : {}),
        filters: filters as NamedTableView["filters"],
        sorts: sorts as NamedTableView["sorts"],
        ...(layout ? { layout } : {}),
      };
      const nextViews = existing
        ? views.map((v) => v.id === viewId ? candidate : v)
        : [...views, candidate];
      next = wrapCalculationError(() => saveTableViews(next, nextViews));
    } else if (item.op === "remove_view") {
      const viewId = getRequiredString(item.viewId, "viewId");
      if (viewId === DEFAULT_TABLE_VIEW_ID) {
        throw new StructuredNoteError("invalid_params", "The default view cannot be removed", 400);
      }
      const views = getTableViews(next);
      if (!views.some((v) => v.id === viewId)) {
        throw new StructuredNoteError("not_found", `Table view not found: ${viewId}`, 404);
      }
      if (views.length <= 1) {
        throw new StructuredNoteError("invalid_params", "A table must keep at least one view", 400);
      }
      next = wrapCalculationError(() => saveTableViews(next, views.filter((v) => v.id !== viewId)));
    } else if (item.op === "add_field") {
      if (next.fields.length >= TABLE_FIELD_LIMIT) throw new StructuredNoteError("table_field_limit", "Table field limit reached", 409);
      const field = tableFieldInput(item.field);
      ensureUniqueTableFieldName(next, field.name);
      const { trackHistory, ...baseField } = field;
      next = addTableField(next, baseField);
      if (trackHistory !== undefined) {
        next = wrapCalculationError(() => setTableHistoryTracking(next, baseField.id, trackHistory));
      } else if (next.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION) {
        next = wrapCalculationError(() => setTableHistoryTracking(next, baseField.id, true));
      }
    } else if (item.op === "update_field") {
      const fieldId = getRequiredString(item.fieldId, "fieldId");
      const current = next.fields.find((field) => field.id === fieldId);
      if (!current) throw new StructuredNoteError("not_found", `Table field not found: ${fieldId}`, 404);
      const patch = tableFieldPatch(current, item.changes);
      if (patch.name !== undefined) ensureUniqueTableFieldName(next, patch.name, fieldId);
      next = wrapCalculationError(() => updateTableField(next, fieldId, patch));
      const finalField = next.fields.find((field) => field.id === fieldId)!;
      if ((patch.type !== undefined || patch.options !== undefined) && ["select", "multiSelect", "date", "datetime", "url"].includes(finalField.type)) {
        next = {
          ...next,
          records: next.records.map((record) => {
            if (validTableValueForField(finalField, record.cells[fieldId])) return record;
            if (finalField.type === "multiSelect") {
              const retained = Array.isArray(record.cells[fieldId])
                ? (record.cells[fieldId] as string[]).filter((item) => typeof item === "string" && Boolean(finalField.options?.includes(item)))
                : [];
              return { ...record, cells: { ...record.cells, [fieldId]: retained } };
            }
            return { ...record, cells: { ...record.cells, [fieldId]: "" } };
          }),
        };
      }
    } else if (item.op === "remove_field") {
      const fieldId = getRequiredString(item.fieldId, "fieldId");
      if (!next.fields.some((field) => field.id === fieldId)) {
        throw new StructuredNoteError("not_found", `Table field not found: ${fieldId}`, 404);
      }
      if (next.fields.length === 1) throw new StructuredNoteError("invalid_params", "A table must keep at least one field", 400);
      next = wrapCalculationError(() => removeTableField(next, fieldId));
    } else {
      throw new StructuredNoteError("invalid_params", "Unknown table schema operation", 400);
    }
  }
  if (!parseTableDocument(serializeTableDocument(next))) {
    throw new StructuredNoteError("invalid_params", "Schema changes produced an invalid table", 400);
  }
  return next;
};

export const tableSchemaImpact = (before: TableDocument, after: TableDocument) => {
  const afterRecords = new Map(after.records.map((record) => [record.id, record]));
  let changedCellCount = 0;
  for (const record of before.records) {
    const nextRecord = afterRecords.get(record.id);
    for (const field of before.fields) {
      const oldValue = record.cells[field.id];
      const newValue = nextRecord?.cells[field.id];
      const hasValue = Array.isArray(oldValue) ? oldValue.length > 0 : oldValue !== null && oldValue !== "";
      if (hasValue && JSON.stringify(oldValue) !== JSON.stringify(newValue)) changedCellCount += 1;
    }
  }
  const retainedResources = listTableAttachmentResourceIds(after);
  const afterEventIds = new Set(after.history?.events.map((event) => event.id) ?? []);
  const clearedEvents = (before.history?.events ?? []).filter((event) => !afterEventIds.has(event.id));
  const clearedFieldIds = new Set(clearedEvents.map((event) => event.fieldId));
  const affectedFormulaFields = clearedEvents.length
    ? after.fields
      .filter((field) => {
        const expr = after.computed?.[field.id];
        return expr !== undefined && formulaReferencesHistoryField(expr, clearedFieldIds);
      })
      .map((field) => field.name)
    : [];
  return {
    changedCellCount,
    removedAttachmentCount: [...listTableAttachmentResourceIds(before)].filter((id) => !retainedResources.has(id)).length,
    ...(clearedEvents.length ? { clearedHistoryCount: clearedEvents.length, affectedFormulaFields } : {}),
  };
};

/** Validates an entire batch before a host persists anything. */
export const applyTableOperations = async (
  document: TableDocument,
  operations: unknown,
  resolveAttachment: (resourceId: string) => Promise<TableAttachment | null>,
) => {
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 100) {
    throw new StructuredNoteError("invalid_params", "operations must include 1–100 changes", 400);
  }
  let next = document;
  let changedCellCount = 0;
  for (const value of operations) {
    const item = tableObject(value, "operation");
    const keys = item.op === "add_field" ? ["op", "field"]
      : item.op === "update_field" ? ["op", "fieldId", "changes"]
      : item.op === "remove_field" ? ["op", "fieldId"]
      : item.op === "add_record" || item.op === "update_record" ? ["op", "recordId", "cells"]
      : item.op === "remove_record" ? ["op", "recordId"] : [];
    if (!keys.length || Object.keys(item).some(key => !keys.includes(key))) throw new StructuredNoteError("invalid_params", "Unsupported table operation or field", 400);
    if (item.op === "add_field" || item.op === "update_field" || item.op === "remove_field") {
      const updated = applyTableSchemaOperations(next, [item]);
      changedCellCount += tableSchemaImpact(next, updated).changedCellCount;
      next = updated;
      continue;
    }
    const recordId = item.op === "add_record" && item.recordId === undefined ? createTableId("rec") : getRequiredString(item.recordId, "recordId");
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(recordId)) throw new StructuredNoteError("invalid_params", "Invalid table record ID", 400);
    const exists = next.records.some(record => record.id === recordId);
    if (item.op === "add_record") {
      if (exists) throw new StructuredNoteError("invalid_params", "Table record ID already exists", 400);
      if (next.records.length >= TABLE_RECORD_LIMIT) throw new StructuredNoteError("table_record_limit", "Table record limit reached", 409);
    } else if (!exists) throw new StructuredNoteError("not_found", "Table record not found", 404);
    if (item.op === "remove_record") {
      next = removeTableRecord(next, recordId);
    } else {
      for (const fieldId of Object.keys(next.computed ?? {})) {
        if (item.cells && Object.hasOwn(item.cells, fieldId)) {
          throw new StructuredNoteError("invalid_params", `Formula field is read-only: ${fieldId}`, 400);
        }
      }
      const cells = await validateTableCells(resolveAttachment, next, item.cells ?? (item.op === "add_record" ? {} : undefined), item.op === "add_record");
      try {
        next = item.op === "add_record" ? addTableRecord(next, recordId, cells, { source: "api" }) : updateTableCells(next, recordId, cells, { source: "api" });
      } catch (error) {
        throw new StructuredNoteError("invalid_params", error instanceof Error ? error.message : String(error), 400);
      }
    }
  }
  if (!parseTableDocument(serializeTableDocument(next))) throw new StructuredNoteError("invalid_params", "Invalid resulting table", 400);
  return { document: next, ...tableSchemaImpact(document, next), changedCellCount };
};
