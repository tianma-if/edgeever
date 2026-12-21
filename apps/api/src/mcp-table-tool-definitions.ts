import {
  TABLE_CHART_AGGREGATIONS,
  TABLE_CHART_DATE_GRANULARITIES,
  TABLE_CHART_TYPES,
  TABLE_FIELD_LIMIT,
  TABLE_FIELD_TYPES,
  TABLE_GALLERY_CARD_SIZES,
  TABLE_GALLERY_COVER_FITS,
  TABLE_MAX_FIELD_WIDTH,
  TABLE_MIN_FIELD_WIDTH,
  TABLE_ROW_HEIGHTS,
  TABLE_SELECT_COLORS,
  TABLE_SUMMARY_TYPES,
  TABLE_VIEW_FILTER_LIMIT,
  TABLE_VIEW_OPERATORS,
} from "@edgeever/shared";

const tableFieldSchema = {
  type: "object",
  required: ["name", "type"],
  additionalProperties: false,
  properties: {
    name: { type: "string", minLength: 1, maxLength: 80 },
    type: { type: "string", enum: [...TABLE_FIELD_TYPES] },
    options: { type: "array", maxItems: 40, items: { type: "string", minLength: 1, maxLength: 80 } },
    optionColors: {
      type: "object",
      additionalProperties: { type: "string", enum: [...TABLE_SELECT_COLORS] },
      description: "Optional explicit color map for select options.",
    },
    trackHistory: { type: "boolean", description: "Enable property change history tracking on this field (upgrades table to v4)." },
  },
};

const tableRuleActionSchema = {
  type: "object",
  required: ["formula"],
  additionalProperties: false,
  properties: {
    fieldId: { type: "string", minLength: 1, description: "Target writable field ID to set." },
    variable: { type: "string", minLength: 1, description: "Intermediate variable name instead of fieldId." },
    formula: { type: "string", minLength: 1, description: 'Formula text expression, e.g. TRIGGER_TIME() or FIELD("fld_x") + 1.' },
  },
};

const tableRuleSchema = {
  type: "object",
  required: ["trigger", "actions"],
  additionalProperties: false,
  properties: {
    trigger: {
      oneOf: [
        { type: "string", enum: ["create"] },
        { type: "object", required: ["fieldId"], additionalProperties: false, properties: { fieldId: { type: "string", minLength: 1 } } },
      ],
    },
    condition: {
      oneOf: [
        { type: "boolean" },
        { type: "string", minLength: 1 },
      ],
      description: 'Boolean or formula text condition, e.g. IN(FIELD("fld_status"), "Done", "Closed"). Defaults to true.',
    },
    cascade: { type: "boolean", description: "Allow rule writes to trigger downstream rules (upgrades table to v4)." },
    actions: { type: "array", minItems: 1, maxItems: 40, items: tableRuleActionSchema },
  },
};

const tableViewSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    id: { type: "string", minLength: 1, maxLength: 80, description: "Existing view ID to update, or omit to create a new view." },
    name: { type: "string", maxLength: 80 },
    match: { type: "string", enum: ["all", "any"] },
    filters: { type: "array", maxItems: 20, items: { type: "object", additionalProperties: true } },
    rowHeight: { type: "string", enum: TABLE_ROW_HEIGHTS },
    columns: {
      type: "array", maxItems: TABLE_FIELD_LIMIT,
      description: "Ordered grid columns for this view. Replaces its column layout; preserve existing widths when moving columns. Unlisted fields follow in schema order. An empty list restores defaults.",
      items: { type: "object", required: ["fieldId"], additionalProperties: false, properties: {
        fieldId: { type: "string", minLength: 1 },
        hidden: { type: "boolean" },
        freezeEnd: { type: "boolean", description: "Freeze visible columns through this column. Set on at most one visible column." },
        width: { type: "integer", minimum: TABLE_MIN_FIELD_WIDTH, maximum: TABLE_MAX_FIELD_WIDTH, description: "Column width in pixels." },
        summary: { type: "string", enum: [...TABLE_SUMMARY_TYPES], description: "Optional column footer summary aggregation." },
      } },
    },
    groupBy: {
      oneOf: [
        { type: "null" },
        {
          type: "object",
          required: ["fieldId"],
          additionalProperties: false,
          properties: {
            fieldId: { type: "string", minLength: 1 },
            direction: { type: "string", enum: ["asc", "desc"] },
          },
        },
      ],
    },
    sorts: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        required: ["fieldId", "direction"],
        additionalProperties: false,
        properties: {
          fieldId: { type: "string", minLength: 1 },
          direction: { type: "string", enum: ["asc", "desc"] },
        },
      },
    },
    layout: {
      oneOf: [
        { type: "null" },
        {
          type: "object",
          required: ["type", "fieldId"],
          additionalProperties: false,
          properties: {
            type: { type: "string", enum: ["board", "calendar"] },
            fieldId: { type: "string", minLength: 1 },
          },
        },
        {
          type: "object",
          required: ["type"],
          additionalProperties: false,
          properties: {
            type: { type: "string", enum: ["list"] },
          },
        },
        {
          type: "object",
          required: ["type"],
          additionalProperties: false,
          properties: {
            type: { type: "string", enum: ["gallery"] },
            coverFieldId: { type: "string", minLength: 1 },
            cardSize: { type: "string", enum: [...TABLE_GALLERY_CARD_SIZES] },
            coverFit: { type: "string", enum: [...TABLE_GALLERY_COVER_FITS] },
          },
        },
        {
          type: "object",
          required: ["type", "chartType", "groupFieldId", "aggregation"],
          additionalProperties: false,
          properties: {
            type: { type: "string", enum: ["chart"] },
            chartType: { type: "string", enum: [...TABLE_CHART_TYPES] },
            groupFieldId: { type: "string", minLength: 1 },
            aggregation: { type: "string", enum: [...TABLE_CHART_AGGREGATIONS] },
            valueFieldId: { type: "string", minLength: 1 },
            dateGranularity: { type: "string", enum: [...TABLE_CHART_DATE_GRANULARITIES] },
          },
        },
      ],
    },
  },
};

export const TABLE_MCP_TOOL_DEFINITIONS = [
  {
    name: "get_table_records",
    description: "Read the schema (fields with readOnly/formula/page metadata, views, automation rules, and schemaVersion) and a page of records (with computed formula values and rowMemoId when an active linked row memo exists) from one structured table memo. Optionally filter/sort by viewId or include property change activity with includeHistory=true. Use field IDs, view IDs, rule indexes, and revision for subsequent writes.",
    inputSchema: {
      type: "object", required: ["memoId"], additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        recordId: { type: "string", minLength: 1 },
        viewId: { type: "string", minLength: 1, description: "Optional named view ID to apply filters and sorts before pagination." },
        offset: { type: "integer", minimum: 0 },
        limit: { type: "integer", minimum: 1, maximum: 100 },
        includeHistory: { type: "boolean", description: "Include property change history events (scoped to recordId when provided)." },
        historyFieldId: { type: "string", minLength: 1, description: "Optional field ID filter when includeHistory=true." },
        historyLimit: { type: "integer", minimum: 1, maximum: 200, description: "Max history events returned when includeHistory=true (default 50)." },
      },
    },
  },
  {
    name: "create_table_memo",
    description: "Create an editable structured table memo from a field plan. Infer field names and types from the user's request, then pass explicit fields. The table starts empty; add_table_record or batch_table_records can populate it. Select fields require options. Set trackHistory=true on fields to enable v4 activity tracking.",
    inputSchema: {
      type: "object", required: ["notebookId", "title", "fields"], additionalProperties: false,
      properties: {
        notebookId: { type: "string", minLength: 1 },
        title: { type: "string", minLength: 1, maxLength: 160 },
        tags: { type: "array", maxItems: 100, items: { type: "string" } },
        fields: { type: "array", minItems: 1, maxItems: 40, items: tableFieldSchema },
      },
    },
  },
  {
    name: "update_table_schema",
    description: 'Apply schema, formula, automation rule, property history, row-note page, and view changes to one structured table memo. Operations: add_field, update_field, remove_field, set_formula (create a new formula column with name+formula or convert/edit an existing non-page column with fieldId+formula using stable field IDs like FIELD("fld_x"), TODAY(), IF, IN, NOT_IN, ===, !==, <, <=, >, >=, &&, ||, !, +, -, *, /, ABS, CONCAT, MINUTES_BETWEEN, DAYS_BETWEEN, HISTORY_LOG, STATUS_PATH, CHANGE_COUNT, ENTER_COUNT, LAST_ENTERED, MINUTES_IN), remove_formula (convert formula column back to a regular type, resetting cells to empty), add_timestamp_rule, add_rule, update_rule, remove_rule, set_track_history, clear_history, set_page_field, upsert_view, remove_view. duplicate_field copies fieldId and all values beside it. insert_field places field beside targetFieldId. move_field moves fieldId beside targetFieldId. auto_fit_column estimates fieldId width from filtered rows. update_view_layout patches width/hidden for fieldId, freezeThrough, rowHeight, match, filters or sorts. Arrays replace existing rules, [] clears them. First use dryRun to preview changedCellCount, removedAttachmentCount, and clearedHistoryCount. If existing values or history would be cleared, pass allowDataChanges=true to execute.',
    inputSchema: {
      type: "object", required: ["memoId", "expectedRevision", "operations"], additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        expectedRevision: { type: "integer", minimum: 0 },
        dryRun: { type: "boolean" },
        allowDataChanges: { type: "boolean" },
        operations: {
          type: "array", minItems: 1, maxItems: 40,
          items: {
            type: "object", required: ["op"], additionalProperties: false,
            properties: {
              op: {
                type: "string",
                enum: [
                  "add_field", "update_field", "remove_field",
                  "set_formula", "remove_formula",
                  "add_timestamp_rule", "add_rule", "update_rule", "remove_rule",
                  "set_track_history", "clear_history", "set_page_field",
                  "upsert_view", "remove_view", "duplicate_field", "insert_field", "move_field", "auto_fit_column", "update_view_layout",
                ],
              },
              targetFieldId: { type: "string", minLength: 1 },
              value: { type: "string", minLength: 1 },
              values: { type: "array", minItems: 1, maxItems: 40, uniqueItems: true, items: { type: "string" }, description: "For add_timestamp_rule, match any of these select options instead of value." },
              fieldId: { oneOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
              name: { type: "string", minLength: 1, maxLength: 80 },
              formula: { type: "string", minLength: 1 },
              type: { type: "string", enum: [...TABLE_FIELD_TYPES] },
              options: { type: "array", maxItems: 40, items: { type: "string", minLength: 1, maxLength: 80 } },
              enabled: { type: "boolean" },
              ruleIndex: { type: "integer", minimum: 0 },
              rule: tableRuleSchema,
              recordId: { type: "string", minLength: 1 },
              eventIds: { type: "array", minItems: 1, maxItems: 500, items: { type: "string", minLength: 1 } },
              viewId: { type: "string", minLength: 1 },
              position: { type: "string", enum: ["left", "right"], description: "Defaults to right." },
              rowHeight: { type: "string", enum: TABLE_ROW_HEIGHTS },
              width: { type: ["integer", "null"], minimum: TABLE_MIN_FIELD_WIDTH, maximum: TABLE_MAX_FIELD_WIDTH, description: "Pixels, or null to reset." },
              hidden: { type: "boolean" },
              summary: { oneOf: [{ type: "string", enum: [...TABLE_SUMMARY_TYPES] }, { type: "null" }] },
              groupBy: tableViewSchema.properties.groupBy,
              freezeThrough: { type: ["string", "null"], description: "Last frozen field ID, or null to unfreeze." },
              match: { type: "string", enum: ["all", "any"] },
              filters: { type: "array", maxItems: TABLE_VIEW_FILTER_LIMIT, items: {
                type: "object", required: ["fieldId", "operator"], properties: {
                  fieldId: { type: "string" }, operator: { type: "string", enum: [...new Set(Object.values(TABLE_VIEW_OPERATORS).flat())] },
                  value: { type: ["string", "number", "boolean"] }, endValue: { type: "string" },
                  values: { type: "array", minItems: 1, maxItems: 40, uniqueItems: true, items: { type: "string" }, description: "Select options for in or notIn." },
                },
              } },
              sorts: { type: "array", items: { type: "object", required: ["fieldId", "direction"], properties: {
                fieldId: { type: "string" }, direction: { type: "string", enum: ["asc", "desc"] },
              } } },
              view: tableViewSchema,
              field: tableFieldSchema,
              changes: {
                type: "object", minProperties: 1, additionalProperties: false,
                properties: {
                  name: tableFieldSchema.properties.name,
                  type: tableFieldSchema.properties.type,
                  options: tableFieldSchema.properties.options,
                  optionColors: tableFieldSchema.properties.optionColors,
                },
              },
            },
          },
        },
      },
    },
  },
  {
    name: "add_table_record",
    description: "Add one record to an existing structured table memo. cells maps field IDs to values; attachment fields accept arrays of resource IDs already uploaded to this memo. Pass the revision returned by get_table_records.",
    inputSchema: {
      type: "object", required: ["memoId", "expectedRevision", "cells"], additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        expectedRevision: { type: "integer", minimum: 0 },
        cells: { type: "object", additionalProperties: true },
      },
    },
  },
  {
    name: "update_table_record",
    description: "Update selected cells of one record in a structured table memo. Other cells remain unchanged. Attachment fields accept arrays of resource IDs already uploaded to this memo.",
    inputSchema: {
      type: "object", required: ["memoId", "recordId", "expectedRevision", "cells"], additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        recordId: { type: "string", minLength: 1 },
        expectedRevision: { type: "integer", minimum: 0 },
        cells: { type: "object", minProperties: 1, additionalProperties: true },
      },
    },
  },
  {
    name: "delete_table_record",
    description: "Delete one record from a structured table memo by record ID. This also releases attachments used only by the removed record.",
    inputSchema: {
      type: "object", required: ["memoId", "recordId", "expectedRevision"], additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        recordId: { type: "string", minLength: 1 },
        expectedRevision: { type: "integer", minimum: 0 },
      },
    },
  },
  {
    name: "batch_table_records",
    description: "Atomically apply 1–50 record operations (add_record, update_record, remove_record) to one structured table memo in a single revision. Rules and property history run per operation in order.",
    inputSchema: {
      type: "object",
      required: ["memoId", "expectedRevision", "operations"],
      additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        expectedRevision: { type: "integer", minimum: 0 },
        operations: {
          type: "array",
          minItems: 1,
          maxItems: 50,
          items: {
            type: "object",
            required: ["op"],
            additionalProperties: false,
            properties: {
              op: { type: "string", enum: ["add_record", "update_record", "remove_record"] },
              recordId: { type: "string", minLength: 1 },
              cells: { type: "object", additionalProperties: true },
            },
          },
        },
      },
    },
  },
  {
    name: "open_table_row_memo",
    description: "Open or create the linked row memo for one record in a structured table memo. Requires a text column enabled as the row-memo field (page=true; enable via update_table_schema with set_page_field if needed). Returns { memo, created }; if the row already has a linked memo, returns it without creating a duplicate. Use update_memo on the returned memo.id to write or edit the row memo body.",
    inputSchema: {
      type: "object",
      required: ["memoId", "recordId"],
      additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1, description: "Structured table memo ID." },
        recordId: { type: "string", minLength: 1, description: "Target row record ID from get_table_records." },
        format: { type: "string", enum: ["all"], description: 'Optional. Pass "all" to also include contentJson and contentText.' },
      },
    },
  },
];
