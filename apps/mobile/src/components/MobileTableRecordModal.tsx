import { useEffect, useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  CELL_TEXT_LIMIT,
  resolveTableSelectOptionColor,
  tableDisplayRecord,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
} from "@edgeever/shared/mobile-native";
import { ChevronLeft, ChevronRight, Copy, ExternalLink, Trash2, X } from "./icons";
import { Alert } from "./LocalizedText";
import { resolveMobileTableTheme, TABLE_BADGE_COLORS } from "../lib/mobile-structured-table";

const todayYmd = () => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

const isSafeUrl = (raw: string) => /^https?:\/\/\S+$/i.test(raw.trim());

export type MobileTableLabels = {
  addRecord: string;
  editRecord: string;
  save: string;
  cancel: string;
  delete: string;
  duplicate: string;
  deleteConfirmTitle: string;
  deleteConfirmBody: string;
  unsavedTitle: string;
  unsavedBody: string;
  discard: string;
  today: string;
  now: string;
  clear: string;
  formulaReadOnly: string;
  attachmentReadOnly: string;
  attachmentOriginalTime: (time: string) => string;
  untitled: string;
};

export function MobileTableRecordModal({
  visible,
  document,
  orderedFields,
  record,
  initialValues,
  recordIndex,
  recordTotal,
  readOnly,
  canDuplicate,
  isDark,
  labels,
  onClose,
  onNavigateRecord,
  onSave,
  onDuplicate,
  onDelete,
}: {
  visible: boolean;
  document: TableDocument;
  orderedFields?: TableField[];
  record: TableRecord | null;
  initialValues?: Record<string, TableCellValue> | null;
  recordIndex?: number;
  recordTotal?: number;
  readOnly: boolean;
  canDuplicate: boolean;
  isDark: boolean;
  labels: MobileTableLabels;
  onClose: () => void;
  onNavigateRecord?: (delta: -1 | 1) => void;
  onSave: (values: Record<string, TableCellValue>, recordId: string | null) => Promise<void>;
  onDuplicate?: (recordId: string) => Promise<void>;
  onDelete?: (recordId: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Record<string, TableCellValue>>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  const fields = useMemo(
    () => (orderedFields && orderedFields.length > 0 ? orderedFields : document.fields),
    [document.fields, orderedFields],
  );

  useEffect(() => {
    if (!visible) return;
    const initial: Record<string, TableCellValue> = {};
    for (const field of document.fields) {
      if (Object.hasOwn(document.computed ?? {}, field.id)) continue;
      if (record && Object.hasOwn(record.cells, field.id)) {
        const val = record.cells[field.id];
        initial[field.id] = Array.isArray(val) ? ([...val] as TableCellValue) : (val ?? null);
      } else if (!record && initialValues && Object.hasOwn(initialValues, field.id)) {
        const val = initialValues[field.id];
        initial[field.id] = Array.isArray(val) ? ([...val] as TableCellValue) : (val ?? null);
      } else if (field.type === "checkbox") {
        initial[field.id] = false;
      } else if (field.type === "number") {
        initial[field.id] = null;
      } else if (field.type === "multiSelect" || field.type === "attachment") {
        initial[field.id] = [];
      } else {
        initial[field.id] = "";
      }
    }
    setDraft(initial);
    setDirty(false);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [document, initialValues, record, visible]);

  const theme = useMemo(() => resolveMobileTableTheme(isDark), [isDark]);
  const displayed = record ? tableDisplayRecord(document, record) : null;

  const updateDraftField = (fieldId: string, value: TableCellValue) => {
    setDirty(true);
    setDraft((prev) => ({ ...prev, [fieldId]: value }));
  };

  const handleSave = async () => {
    if (saving || readOnly) return;
    setSaving(true);
    try {
      const normalized: Record<string, TableCellValue> = {};
      for (const field of document.fields) {
        if (Object.hasOwn(document.computed ?? {}, field.id) || field.type === "attachment") continue;
        const raw = draft[field.id];
        if (field.type === "number") {
          if (raw === null || raw === undefined || raw === "") normalized[field.id] = null;
          else {
            const parsed = Number(raw);
            normalized[field.id] = Number.isFinite(parsed) ? parsed : null;
          }
        } else {
          normalized[field.id] = raw ?? null;
        }
      }
      await onSave(normalized, record?.id ?? null);
      setDirty(false);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const requestNavigate = (delta: -1 | 1) => {
    if (!onNavigateRecord || saving) return;
    if (!dirty) {
      onNavigateRecord(delta);
      return;
    }
    Alert.alert(labels.unsavedTitle, labels.unsavedBody, [
      { text: labels.cancel, style: "cancel" },
      {
        text: labels.discard,
        style: "destructive",
        onPress: () => {
          setDirty(false);
          onNavigateRecord(delta);
        },
      },
    ]);
  };

  const confirmDelete = () => {
    if (!record || !onDelete) return;
    Alert.alert(labels.deleteConfirmTitle, labels.deleteConfirmBody, [
      { text: labels.cancel, style: "cancel" },
      {
        text: labels.delete,
        style: "destructive",
        onPress: () => {
          void onDelete(record.id).then(onClose);
        },
      },
    ]);
  };

  const canGoPrev = Boolean(
    record && onNavigateRecord && typeof recordIndex === "number" && recordIndex > 0,
  );
  const canGoNext = Boolean(
    record
      && onNavigateRecord
      && typeof recordIndex === "number"
      && typeof recordTotal === "number"
      && recordIndex < recordTotal - 1,
  );

  const renderFieldInput = (field: TableField) => {
    const isFormula = Object.hasOwn(document.computed ?? {}, field.id);
    if (isFormula) {
      const val = displayed?.cells[field.id];
      const text = val === null || val === undefined || val === "" ? "—" : String(val);
      return (
        <View style={[styles.readonlyBox, { backgroundColor: theme.controlBg, borderColor: theme.borderColor }]}>
          <Text style={[styles.readonlyText, { color: theme.textColor }]}>{text}</Text>
        </View>
      );
    }

    if (field.type === "attachment") {
      const items = Array.isArray(draft[field.id])
        ? (draft[field.id] as Array<{ resourceId?: string; filename?: string; sourceModifiedAt?: string | null } | string>)
        : [];
      const entries = items
        .map((item) => {
          if (typeof item === "string") return { filename: item, sourceModifiedAt: null };
          const filename = item.filename ?? "";
          if (!filename) return null;
          const time = item.sourceModifiedAt ? new Date(item.sourceModifiedAt) : null;
          const formattedTime = time && Number.isFinite(time.getTime())
            ? time.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
            : null;
          return { filename, formattedTime };
        })
        .filter((entry): entry is { filename: string; formattedTime: string | null } => Boolean(entry));
      return (
        <View style={[styles.readonlyBox, { backgroundColor: theme.controlBg, borderColor: theme.borderColor }]}>
          {entries.length === 0 ? (
            <Text style={[styles.readonlyText, { color: theme.mutedColor }]}>{labels.attachmentReadOnly}</Text>
          ) : (
            <View style={{ gap: 6 }}>
              {entries.map((entry, idx) => (
                <View key={`${entry.filename}-${idx}`}>
                  <Text style={[styles.readonlyText, { color: theme.textColor }]}>{entry.filename}</Text>
                  {entry.formattedTime ? (
                    <Text style={{ fontSize: 11, color: theme.mutedColor }}>
                      {labels.attachmentOriginalTime(entry.formattedTime)}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          )}
        </View>
      );
    }

    if (field.type === "checkbox") {
      return (
        <View style={styles.switchRow}>
          <Switch
            value={draft[field.id] === true}
            disabled={readOnly}
            ios_backgroundColor={isDark ? "#475569" : "#cbd5e1"}
            thumbColor={isDark ? "#f2f2f2" : "#ffffff"}
            trackColor={isDark ? { false: "#475569", true: "#64748b" } : { false: "#cbd5e1", true: "#525252" }}
            onValueChange={(next) => updateDraftField(field.id, next)}
          />
        </View>
      );
    }

    if (field.type === "select") {
      const current = typeof draft[field.id] === "string" ? (draft[field.id] as string) : "";
      const options = field.options ?? [];
      return (
        <View style={styles.chipWrap}>
          {options.map((option) => {
            const active = current === option;
            const color = resolveTableSelectOptionColor(field, option);
            const palette = TABLE_BADGE_COLORS[color];
            return (
              <Pressable
                key={option}
                disabled={readOnly}
                onPress={() => updateDraftField(field.id, active ? "" : option)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? (isDark ? palette.darkBg : palette.bg) : theme.controlBg,
                    borderColor: active ? (isDark ? palette.darkFg : palette.fg) : theme.borderColor,
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? (isDark ? palette.darkFg : palette.fg) : theme.textColor }]}>
                  {option}
                </Text>
              </Pressable>
            );
          })}
          {!readOnly && current ? (
            <Pressable
              onPress={() => updateDraftField(field.id, "")}
              style={[styles.chip, { backgroundColor: theme.controlBg, borderColor: theme.borderColor }]}
            >
              <Text style={[styles.chipText, { color: theme.mutedColor }]}>{labels.clear}</Text>
            </Pressable>
          ) : null}
        </View>
      );
    }

    if (field.type === "multiSelect") {
      const current = Array.isArray(draft[field.id]) ? (draft[field.id] as string[]) : [];
      const selectedSet = new Set(current);
      const options = [...new Set([...(field.options ?? []), ...current])];
      return (
        <View style={styles.chipWrap}>
          {options.map((option) => {
            const active = selectedSet.has(option);
            const color = resolveTableSelectOptionColor(field, option);
            const palette = TABLE_BADGE_COLORS[color];
            return (
              <Pressable
                key={option}
                disabled={readOnly}
                onPress={() => {
                  const next = active ? current.filter((item) => item !== option) : [...current, option];
                  updateDraftField(field.id, next);
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? (isDark ? palette.darkBg : palette.bg) : theme.controlBg,
                    borderColor: active ? (isDark ? palette.darkFg : palette.fg) : theme.borderColor,
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? (isDark ? palette.darkFg : palette.fg) : theme.textColor }]}>
                  {option}
                </Text>
              </Pressable>
            );
          })}
        </View>
      );
    }

    if (field.type === "date" || field.type === "datetime") {
      const str = typeof draft[field.id] === "string" ? (draft[field.id] as string) : "";
      return (
        <View style={styles.inlineRow}>
          <TextInput
            value={str}
            editable={!readOnly}
            placeholder={field.type === "date" ? "YYYY-MM-DD" : "YYYY-MM-DDTHH:mm:ssZ"}
            placeholderTextColor={theme.mutedColor}
            selectionColor={theme.textColor}
            onChangeText={(text) => updateDraftField(field.id, text)}
            style={[
              styles.input,
              { flex: 1, backgroundColor: theme.controlBg, borderColor: theme.borderColor, color: theme.textColor },
            ]}
          />
          {!readOnly && (
            <Pressable
              onPress={() =>
                updateDraftField(field.id, field.type === "date" ? todayYmd() : new Date().toISOString())
              }
              style={[styles.quickBtn, { backgroundColor: theme.controlBg, borderColor: theme.borderColor }]}
            >
              <Text style={[styles.quickBtnText, { color: theme.textColor }]}>
                {field.type === "date" ? labels.today : labels.now}
              </Text>
            </Pressable>
          )}
        </View>
      );
    }

    if (field.type === "url") {
      const str = typeof draft[field.id] === "string" ? (draft[field.id] as string) : "";
      return (
        <View style={styles.inlineRow}>
          <TextInput
            value={str}
            editable={!readOnly}
            autoCapitalize="none"
            keyboardType="url"
            placeholder="https://"
            placeholderTextColor={theme.mutedColor}
            selectionColor={theme.textColor}
            onChangeText={(text) => updateDraftField(field.id, text)}
            style={[
              styles.input,
              { flex: 1, backgroundColor: theme.controlBg, borderColor: theme.borderColor, color: theme.textColor },
            ]}
          />
          {isSafeUrl(str) && (
            <Pressable
              onPress={() => { void Linking.openURL(str.trim()); }}
              style={[styles.quickBtn, { backgroundColor: theme.controlBg, borderColor: theme.borderColor }]}
            >
              <ExternalLink color={theme.textColor} size={16} />
            </Pressable>
          )}
        </View>
      );
    }

    const str = draft[field.id] === null || draft[field.id] === undefined ? "" : String(draft[field.id]);
    return (
      <TextInput
        value={str}
        editable={!readOnly}
        maxLength={CELL_TEXT_LIMIT}
        multiline={field.type === "text"}
        keyboardType={field.type === "number" ? "decimal-pad" : "default"}
        placeholderTextColor={theme.mutedColor}
        selectionColor={theme.textColor}
        onChangeText={(text) => updateDraftField(field.id, text)}
        style={[
          styles.input,
          field.type === "text" && styles.multilineInput,
          { backgroundColor: theme.controlBg, borderColor: theme.borderColor, color: theme.textColor },
        ]}
      />
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior="padding"
        style={[styles.container, { backgroundColor: theme.surfaceBg }]}
      >
        <View style={[styles.header, { borderBottomColor: theme.borderColor }]}>
          <Pressable onPress={onClose} style={styles.iconBtn} hitSlop={8}>
            <X color={theme.textColor} size={20} />
          </Pressable>

          <View style={styles.headerCenter}>
            <Text style={[styles.headerTitle, { color: theme.textColor }]} numberOfLines={1}>
              {record ? labels.editRecord : labels.addRecord}
            </Text>
            {record && typeof recordIndex === "number" && typeof recordTotal === "number" && recordTotal > 1 ? (
              <View style={styles.pagerRow}>
                <Pressable
                  disabled={!canGoPrev}
                  onPress={() => requestNavigate(-1)}
                  hitSlop={8}
                  style={[styles.pagerBtn, !canGoPrev && styles.pagerDisabled]}
                >
                  <ChevronLeft color={theme.mutedColor} size={15} />
                </Pressable>
                <Text style={[styles.pagerText, { color: theme.mutedColor }]}>
                  {recordIndex + 1} / {recordTotal}
                </Text>
                <Pressable
                  disabled={!canGoNext}
                  onPress={() => requestNavigate(1)}
                  hitSlop={8}
                  style={[styles.pagerBtn, !canGoNext && styles.pagerDisabled]}
                >
                  <ChevronRight color={theme.mutedColor} size={15} />
                </Pressable>
              </View>
            ) : null}
          </View>

          {!readOnly ? (
            <Pressable
              onPress={() => { void handleSave(); }}
              disabled={saving}
              style={[styles.saveBtn, { backgroundColor: theme.controlActiveBg }]}
            >
              <Text style={[styles.saveBtnText, { color: theme.controlActiveText }]}>{labels.save}</Text>
            </Pressable>
          ) : (
            <View style={styles.iconBtn} />
          )}
        </View>

        <ScrollView ref={scrollRef} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {fields.map((field) => {
            const isFormula = Object.hasOwn(document.computed ?? {}, field.id);
            return (
              <View key={field.id} style={styles.fieldBlock}>
                <Text style={[styles.fieldLabel, { color: theme.mutedColor }]}>
                  {field.name}{isFormula ? ` · ${labels.formulaReadOnly}` : ""}
                </Text>
                {renderFieldInput(field)}
              </View>
            );
          })}

          {record && !readOnly && (
            <View style={[styles.footerActions, { borderTopColor: theme.borderColor }]}>
              {canDuplicate && onDuplicate && (
                <Pressable
                  onPress={() => { void onDuplicate(record.id).then(onClose); }}
                  style={[styles.secondaryBtn, { backgroundColor: theme.controlBg, borderColor: theme.borderColor }]}
                >
                  <Copy color={theme.textColor} size={15} />
                  <Text style={[styles.secondaryBtnText, { color: theme.textColor }]}>{labels.duplicate}</Text>
                </Pressable>
              )}
              {onDelete && (
                <Pressable
                  onPress={confirmDelete}
                  style={[styles.secondaryBtn, { backgroundColor: theme.controlBg, borderColor: theme.dangerColor }]}
                >
                  <Trash2 color={theme.dangerColor} size={15} />
                  <Text style={[styles.secondaryBtnText, { color: theme.dangerColor }]}>{labels.delete}</Text>
                </Pressable>
              )}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headerCenter: { flex: 1, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 15, fontWeight: "600" },
  pagerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 2,
  },
  pagerBtn: { paddingHorizontal: 4, paddingVertical: 1 },
  pagerDisabled: { opacity: 0.3 },
  pagerText: { fontSize: 11, fontVariant: ["tabular-nums"] },
  saveBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8 },
  saveBtnText: { fontSize: 14, fontWeight: "600" },
  body: { padding: 16, gap: 15, paddingBottom: 40 },
  fieldBlock: { gap: 6 },
  fieldLabel: { fontSize: 12, fontWeight: "500" },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
  },
  multilineInput: { minHeight: 44, textAlignVertical: "top" },
  readonlyBox: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  readonlyText: { fontSize: 14 },
  switchRow: { flexDirection: "row", alignItems: "center", paddingVertical: 4 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 13, fontWeight: "500" },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  quickBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  quickBtnText: { fontSize: 13, fontWeight: "500" },
  footerActions: {
    marginTop: 12,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
  },
  secondaryBtnText: { fontSize: 14, fontWeight: "500" },
});
