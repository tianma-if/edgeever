import { useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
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
  type TableSelectColor,
} from "@edgeever/shared/mobile-native";
import { Copy, ExternalLink, Trash2, X } from "./icons";

const OPTION_CHIP_COLORS: Record<TableSelectColor, { bg: string; fg: string; darkBg: string; darkFg: string }> = {
  blue: { bg: "#dbeafe", fg: "#1d4ed8", darkBg: "#1e3a5f", darkFg: "#93c5fd" },
  rose: { bg: "#ffe4e6", fg: "#be123c", darkBg: "#4c1d24", darkFg: "#fda4af" },
  purple: { bg: "#f3e8ff", fg: "#7e22ce", darkBg: "#3b1f5e", darkFg: "#d8b4fe" },
  amber: { bg: "#fef3c7", fg: "#b45309", darkBg: "#4d3514", darkFg: "#fcd34d" },
  orange: { bg: "#ffedd5", fg: "#c2410c", darkBg: "#522b14", darkFg: "#fdba74" },
  green: { bg: "#dcfce7", fg: "#15803d", darkBg: "#14452f", darkFg: "#86efac" },
  teal: { bg: "#ccfbf1", fg: "#0f766e", darkBg: "#134340", darkFg: "#5eead4" },
  pink: { bg: "#fce7f3", fg: "#be185d", darkBg: "#4d1d35", darkFg: "#f9a8d4" },
  gray: { bg: "#f1f5f9", fg: "#475569", darkBg: "#334155", darkFg: "#cbd5e1" },
};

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
  today: string;
  now: string;
  clear: string;
  formulaReadOnly: string;
  attachmentReadOnly: string;
  untitled: string;
};

export function MobileTableRecordModal({
  visible,
  document,
  record,
  readOnly,
  canDuplicate,
  isDark,
  labels,
  onClose,
  onSave,
  onDuplicate,
  onDelete,
}: {
  visible: boolean;
  document: TableDocument;
  record: TableRecord | null;
  readOnly: boolean;
  canDuplicate: boolean;
  isDark: boolean;
  labels: MobileTableLabels;
  onClose: () => void;
  onSave: (values: Record<string, TableCellValue>, recordId: string | null) => Promise<void>;
  onDuplicate?: (recordId: string) => Promise<void>;
  onDelete?: (recordId: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Record<string, TableCellValue>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const initial: Record<string, TableCellValue> = {};
    for (const field of document.fields) {
      if (Object.hasOwn(document.computed ?? {}, field.id)) continue;
      if (record && Object.hasOwn(record.cells, field.id)) {
        const val = record.cells[field.id];
        initial[field.id] = Array.isArray(val) ? [...val] as TableCellValue : (val ?? null);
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
  }, [document, record, visible]);

  const displayed = record ? tableDisplayRecord(document, record) : null;
  const surfaceBg = isDark ? "#0f172a" : "#ffffff";
  const cardBg = isDark ? "#1e293b" : "#f8fafc";
  const borderColor = isDark ? "#334155" : "#e2e8f0";
  const textColor = isDark ? "#f8fafc" : "#0f172a";
  const mutedColor = isDark ? "#94a3b8" : "#64748b";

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
      onClose();
    } finally {
      setSaving(false);
    }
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

  const renderFieldInput = (field: TableField) => {
    const isFormula = Object.hasOwn(document.computed ?? {}, field.id);
    if (isFormula) {
      const val = displayed?.cells[field.id];
      const text = val === null || val === undefined || val === "" ? "—" : String(val);
      return (
        <View style={[styles.readonlyBox, { backgroundColor: cardBg, borderColor }]}>
          <Text style={[styles.readonlyText, { color: textColor }]}>{text}</Text>
        </View>
      );
    }

    if (field.type === "attachment") {
      const items = Array.isArray(draft[field.id]) ? draft[field.id] as { filename?: string }[] : [];
      const names = items.map((item) => (typeof item === "string" ? item : item.filename ?? "")).filter(Boolean).join(", ");
      return (
        <View style={[styles.readonlyBox, { backgroundColor: cardBg, borderColor }]}>
          <Text style={[styles.readonlyText, { color: mutedColor }]}>
            {names || labels.attachmentReadOnly}
          </Text>
        </View>
      );
    }

    if (field.type === "checkbox") {
      return (
        <View style={styles.switchRow}>
          <Switch
            value={draft[field.id] === true}
            disabled={readOnly}
            onValueChange={(next) => setDraft((prev) => ({ ...prev, [field.id]: next }))}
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
            const palette = OPTION_CHIP_COLORS[color];
            return (
              <Pressable
                key={option}
                disabled={readOnly}
                onPress={() => setDraft((prev) => ({ ...prev, [field.id]: active ? "" : option }))}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? (isDark ? palette.darkBg : palette.bg) : cardBg,
                    borderColor: active ? (isDark ? palette.darkFg : palette.fg) : borderColor,
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? (isDark ? palette.darkFg : palette.fg) : textColor }]}>
                  {option}
                </Text>
              </Pressable>
            );
          })}
          {!readOnly && current ? (
            <Pressable
              onPress={() => setDraft((prev) => ({ ...prev, [field.id]: "" }))}
              style={[styles.chip, { backgroundColor: cardBg, borderColor }]}
            >
              <Text style={[styles.chipText, { color: mutedColor }]}>{labels.clear}</Text>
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
            const palette = OPTION_CHIP_COLORS[color];
            return (
              <Pressable
                key={option}
                disabled={readOnly}
                onPress={() => {
                  const next = active ? current.filter((item) => item !== option) : [...current, option];
                  setDraft((prev) => ({ ...prev, [field.id]: next }));
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? (isDark ? palette.darkBg : palette.bg) : cardBg,
                    borderColor: active ? (isDark ? palette.darkFg : palette.fg) : borderColor,
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? (isDark ? palette.darkFg : palette.fg) : textColor }]}>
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
            placeholderTextColor={mutedColor}
            onChangeText={(text) => setDraft((prev) => ({ ...prev, [field.id]: text }))}
            style={[styles.input, { flex: 1, backgroundColor: cardBg, borderColor, color: textColor }]}
          />
          {!readOnly && (
            <Pressable
              onPress={() => setDraft((prev) => ({
                ...prev,
                [field.id]: field.type === "date" ? todayYmd() : new Date().toISOString(),
              }))}
              style={[styles.quickBtn, { backgroundColor: cardBg, borderColor }]}
            >
              <Text style={[styles.quickBtnText, { color: textColor }]}>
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
            placeholderTextColor={mutedColor}
            onChangeText={(text) => setDraft((prev) => ({ ...prev, [field.id]: text }))}
            style={[styles.input, { flex: 1, backgroundColor: cardBg, borderColor, color: textColor }]}
          />
          {isSafeUrl(str) && (
            <Pressable
              onPress={() => { void Linking.openURL(str.trim()); }}
              style={[styles.quickBtn, { backgroundColor: cardBg, borderColor }]}
            >
              <ExternalLink color={textColor} size={16} />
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
        placeholderTextColor={mutedColor}
        onChangeText={(text) => setDraft((prev) => ({ ...prev, [field.id]: text }))}
        style={[
          styles.input,
          field.type === "text" && styles.multilineInput,
          { backgroundColor: cardBg, borderColor, color: textColor },
        ]}
      />
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={[styles.container, { backgroundColor: surfaceBg }]}
      >
        <View style={[styles.header, { borderBottomColor: borderColor }]}>
          <Pressable onPress={onClose} style={styles.iconBtn} hitSlop={8}>
            <X color={textColor} size={20} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: textColor }]} numberOfLines={1}>
            {record ? labels.editRecord : labels.addRecord}
          </Text>
          {!readOnly ? (
            <Pressable onPress={() => { void handleSave(); }} disabled={saving} style={styles.saveBtn}>
              <Text style={styles.saveBtnText}>{labels.save}</Text>
            </Pressable>
          ) : (
            <View style={styles.iconBtn} />
          )}
        </View>

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {document.fields.map((field) => {
            const isFormula = Object.hasOwn(document.computed ?? {}, field.id);
            return (
              <View key={field.id} style={styles.fieldBlock}>
                <Text style={[styles.fieldLabel, { color: mutedColor }]}>
                  {field.name}{isFormula ? ` · ${labels.formulaReadOnly}` : ""}
                </Text>
                {renderFieldInput(field)}
              </View>
            );
          })}

          {record && !readOnly && (
            <View style={[styles.footerActions, { borderTopColor: borderColor }]}>
              {canDuplicate && onDuplicate && (
                <Pressable
                  onPress={() => { void onDuplicate(record.id).then(onClose); }}
                  style={[styles.secondaryBtn, { backgroundColor: cardBg, borderColor }]}
                >
                  <Copy color={textColor} size={15} />
                  <Text style={[styles.secondaryBtnText, { color: textColor }]}>{labels.duplicate}</Text>
                </Pressable>
              )}
              {onDelete && (
                <Pressable
                  onPress={confirmDelete}
                  style={[styles.secondaryBtn, { backgroundColor: cardBg, borderColor: "#ef4444" }]}
                >
                  <Trash2 color="#ef4444" size={15} />
                  <Text style={[styles.secondaryBtnText, { color: "#ef4444" }]}>{labels.delete}</Text>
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
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, textAlign: "center", fontSize: 16, fontWeight: "600" },
  saveBtn: { backgroundColor: "#16a06e", paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8 },
  saveBtnText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
  body: { padding: 16, gap: 16, paddingBottom: 40 },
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
