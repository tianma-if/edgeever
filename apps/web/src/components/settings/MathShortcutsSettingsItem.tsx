import { Keyboard, Plus, RotateCcw, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MathVisualInput } from "@/components/editor/MathVisualInput";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  defaultMathShortcuts,
  inspectMathShortcuts,
  MAX_MATH_SHORTCUTS,
  readMathShortcuts,
  saveMathShortcuts,
  type MathShortcut,
  type MathShortcuts,
} from "@/lib/math-shortcuts";
import {
  SETTINGS_ITEM_DESCRIPTION_CLASSNAME,
  SETTINGS_ITEM_ICON_CLASSNAME,
  SETTINGS_ITEM_TITLE_CLASSNAME,
} from "./settings-ui";

const columns = "grid grid-cols-[minmax(3.5rem,1fr)_minmax(5rem,2fr)_3rem_2rem] items-center gap-1 sm:grid-cols-[1fr_2fr_6rem_2rem] sm:gap-2";

const nativeOnly = {};

const MathShortcutsEditor = ({ initial, onClose, onSave }: {
  initial: MathShortcuts;
  onClose: () => void;
  onSave: (next: MathShortcuts) => void;
}) => {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [rules, setRules] = useState(initial.rules);
  const [sample, setSample] = useState("");
  const [failed, setFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const { rows, entries, valid } = useMemo(() => inspectMathShortcuts(rules), [rules]);
  const examples = enabled && Object.keys(entries).length
    ? Object.entries(entries).slice(0, 4).map(([trigger, latex]) => (/^[\^_]/.test(latex) ? "x" : "") + trigger)
    : ["alpha", "sqrt", "x/2"];
  const update = (index: number, patch: Partial<MathShortcut>) => {
    setRules(rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule));
  };

  return (
    <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl flex-col gap-0 overflow-hidden p-0">
      <DialogHeader className="border-b border-slate-200 px-5 py-4 pr-12 text-left">
        <DialogTitle className="text-sm">{t("settings.mathShortcutsTitle")}</DialogTitle>
        <DialogDescription className="text-xs">{t("settings.mathShortcutsDescription")}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">{t("settings.mathShortcutsEnable")}</span>
          <Switch checked={enabled} onCheckedChange={setEnabled} aria-label={t("settings.mathShortcutsEnable")} />
        </div>
        <div className="space-y-2 rounded-lg bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
            <label htmlFor={id}>{t("settings.mathShortcutsTry")}</label>
            <code className="min-w-0 flex-1 truncate text-slate-500">{examples.join(" · ")}</code>
            <Button size="sm" variant="ghost" onClick={() => {
              setSample("");
              document.getElementById(id)?.focus();
            }}>{t("settings.mathShortcutsClear")}</Button>
          </div>
          {failed ? <p role="alert" className="text-xs">{t("mathFormulaDialog.loadError")}</p> : (
            <MathVisualInput
              id={id}
              label={t("settings.mathShortcutsTry")}
              loadingLabel={t("mathFormulaDialog.loading")}
              language={i18n.resolvedLanguage ?? i18n.language}
              value={sample}
              previewShortcuts={enabled ? entries : nativeOnly}
              onChange={setSample}
              onLoadError={() => setFailed(true)}
            />
          )}
          <div className="flex gap-3 text-xs text-slate-500">
            <span>LaTeX</span>
            <code className="min-w-0 break-all text-slate-800">{sample || "—"}</code>
          </div>
        </div>
        {enabled && (
          <div className="space-y-2">
            <div className={columns + " text-xs text-slate-500"}>
              <span>{t("settings.mathShortcutsTrigger")}</span>
              <span>LaTeX</span>
              <span className="text-center">{t("mathFormulaDialog.preview")}</span>
            </div>
            {rules.map(({ trigger, latex }, i) => (
              <div className={columns} key={i}>
                <Input
                  className="h-9 min-w-0 px-2 font-mono text-xs"
                  aria-label={t("settings.mathShortcutsTrigger") + " " + (i + 1)}
                  value={trigger}
                  maxLength={16}
                  spellCheck={false}
                  placeholder="@g"
                  aria-invalid={!rows[i].validTrigger}
                  onChange={(e) => update(i, { trigger: e.target.value })}
                />
                <Input
                  className="h-9 min-w-0 px-2 font-mono text-xs"
                  aria-label={"LaTeX " + (i + 1)}
                  value={latex}
                  maxLength={120}
                  spellCheck={false}
                  placeholder={"\\gamma"}
                  aria-invalid={!rows[i].preview}
                  onChange={(e) => update(i, { latex: e.target.value })}
                />
                <span className="overflow-hidden text-center text-sm" dangerouslySetInnerHTML={{ __html: rows[i].preview ?? "—" }} />
                <Button
                  variant="ghost" size="icon" aria-label={t("common.delete") + " " + (trigger || i + 1)}
                  onClick={() => setRules(rules.filter((_, j) => i !== j))}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button size="sm" variant="outline" disabled={rules.length >= MAX_MATH_SHORTCUTS}
                onClick={() => setRules([...rules, { trigger: "", latex: "" }])}>
                <Plus className="h-3.5 w-3.5" />{t("settings.mathShortcutsAdd")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRules(defaultMathShortcuts())}>
                <RotateCcw className="h-3.5 w-3.5" />{t("shortcuts.reset")}
              </Button>
            </div>
            <p className="text-xs leading-5 text-slate-500">{t("settings.mathShortcutsHint")}</p>
            {!valid && <p role="alert" className="text-xs text-rose-600">{t("settings.mathShortcutsInvalid")}</p>}
          </div>
        )}
        {saveFailed && <p role="alert" className="text-xs text-rose-600">{t("shortcuts.saveFailed")}</p>}
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
        <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="solid" disabled={enabled && !valid} onClick={() => {
          const next = { enabled, rules: valid ? rules : initial.rules };
          if (saveMathShortcuts(next)) onSave(next);
          else setSaveFailed(true);
        }}>{t("common.save")}</Button>
      </div>
    </DialogContent>
  );
};

export const MathShortcutsSettingsItem = () => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(readMathShortcuts);
  return (
    <div className="flex min-h-16 items-center justify-between gap-4 px-4 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <Keyboard className={SETTINGS_ITEM_ICON_CLASSNAME} />
        <div>
          <div className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("settings.mathShortcutsTitle")}</div>
          <div className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>
            {settings.enabled ? t("settings.mathShortcutsActive", { total: settings.rules.length }) : t("settings.mathShortcutsDescription")}
          </div>
        </div>
      </div>
      <Button size="sm" variant="outline" aria-label={t("settings.mathShortcutsTitle")} onClick={() => {
        setSettings(readMathShortcuts());
        setOpen(true);
      }}>{t("common.edit")}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <MathShortcutsEditor initial={settings} onClose={() => setOpen(false)}
          onSave={(next) => { setSettings(next); setOpen(false); }} />}
      </Dialog>
    </div>
  );
};
