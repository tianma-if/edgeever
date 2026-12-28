import { describe, expect, test } from "bun:test";
import { groupPluginSettingFields } from "./plugin-settings-layout.ts";

describe("plugin settings layout", () => {
  test("groups consecutive topic switches without absorbing unrelated switches", () => {
    const fields = [
      { key: "topics.ai", type: "boolean", label: "AI" },
      { key: "topics.engineering", type: "boolean", label: "Engineering" },
      { key: "topics.science", type: "boolean", label: "Science" },
      { key: "translation.auto-enabled", type: "boolean", label: "Translate" },
      { key: "translation.target-language", type: "select", label: "Language", options: [{ value: "en", label: "English" }] },
      { key: "digest.auto-enabled", type: "boolean", label: "Digest" },
    ];

    const groups = groupPluginSettingFields(fields);
    expect(groups.map((group) => ({ compact: group.compact, keys: group.fields.map((field) => field.key) }))).toEqual([
      { compact: true, keys: ["topics.ai", "topics.engineering", "topics.science"] },
      { compact: false, keys: ["translation.auto-enabled", "translation.target-language"] },
      { compact: false, keys: ["digest.auto-enabled"] },
    ]);
  });

  test("keeps short boolean runs in the standard full-width layout", () => {
    const fields = [
      { key: "alerts.email", type: "boolean", label: "Email" },
      { key: "alerts.push", type: "boolean", label: "Push" },
    ];

    expect(groupPluginSettingFields(fields).map((group) => ({ compact: group.compact, keys: group.fields.map((field) => field.key) }))).toEqual([
      { compact: false, keys: ["alerts.email", "alerts.push"] },
    ]);
  });

  test("keeps settings without dot namespaces in a single unified group", () => {
    const fields = [
      { key: "global-filter", type: "text", label: "Filter" },
      { key: "task-format", type: "select", label: "Format", options: [{ value: "dataview", label: "Dataview" }] },
      { key: "set-done-date", type: "boolean", label: "Done date" },
      { key: "set-cancelled-date", type: "boolean", label: "Cancelled date" },
      { key: "set-created-date", type: "boolean", label: "Created date" },
      { key: "recurrence-insert", type: "select", label: "Recurrence", options: [{ value: "before", label: "Before" }] },
    ];

    expect(groupPluginSettingFields(fields).map((group) => ({ compact: group.compact, keys: group.fields.map((field) => field.key) }))).toEqual([
      { compact: false, keys: ["global-filter", "task-format", "set-done-date", "set-cancelled-date", "set-created-date", "recurrence-insert"] },
    ]);
  });

  test("renders declared groups as a parent setting instead of compact cards", () => {
    const declaredGroups = [
      { id: "sources", label: "Session sources", description: "Choose local agents to scan." },
    ];
    const fields = [
      { key: "sources.claude-code", type: "boolean", label: "Claude Code" },
      { key: "sources.codex", type: "boolean", label: "Codex" },
      { key: "sources.antigravity", type: "boolean", label: "Antigravity" },
      { key: "memory.auto-enabled", type: "boolean", label: "Auto-sync" },
    ];

    const groups = groupPluginSettingFields(fields, declaredGroups);
    expect(groups.map((item) => ({
      compact: item.compact,
      groupId: item.group?.id ?? null,
      keys: item.fields.map((field) => field.key),
    }))).toEqual([
      { compact: false, groupId: "sources", keys: ["sources.claude-code", "sources.codex", "sources.antigravity"] },
      { compact: false, groupId: null, keys: ["memory.auto-enabled"] },
    ]);
  });

  test("binds explicit field.group even without a dot namespace", () => {
    const declaredGroups = [{ id: "channels", label: "Channels" }];
    const fields = [
      { key: "email", type: "boolean", label: "Email", group: "channels" },
      { key: "desktop", type: "boolean", label: "Desktop", group: "channels" },
      { key: "quiet-hours", type: "text", label: "Quiet hours" },
    ];

    const groups = groupPluginSettingFields(fields, declaredGroups);
    expect(groups.map((item) => ({
      compact: item.compact,
      groupId: item.group?.id ?? null,
      keys: item.fields.map((field) => field.key),
    }))).toEqual([
      { compact: false, groupId: "channels", keys: ["email", "desktop"] },
      { compact: false, groupId: null, keys: ["quiet-hours"] },
    ]);
  });
});
