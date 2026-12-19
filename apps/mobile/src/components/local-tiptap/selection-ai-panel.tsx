import {
  AI_SELECTED_TEXT_ACTIONS,
  AI_TARGET_LANGUAGES,
  AI_TONES,
  AI_WHOLE_NOTE_ACTIONS,
  buildAiAssistantLastActionPreference,
  writeStoredAiAssistantLastActionPreference,
  type AiAction,
  type AiPromptTemplate,
  type AiTargetLanguage,
  type AiTone,
} from "@edgeever/shared";
import { formatAiPartList } from "@edgeever/shared/ai-generation";
import { getMobileEditorCopy, type MobileEditorLocale } from "@edgeever/shared/mobile-editor";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import {
  AI_PROMPT_OPTION_PREFIX,
  fallbackPromptParameterKind,
  fallbackPromptResultMode,
  type MobileAiPanelState,
  type MobileAiPickerKind,
  type MobileAiPickerOption,
} from "./types";

const MobileAiPickerField = ({
  disabled,
  expanded,
  label,
  onOpen,
  value,
}: {
  disabled: boolean;
  expanded: boolean;
  label: string;
  onOpen: () => void;
  value: string;
}) => (
  <div className="edgeever-ai-picker-field">
    <span>{label}</span>
    <button
      aria-expanded={expanded}
      aria-haspopup="dialog"
      className="edgeever-ai-picker-trigger"
      disabled={disabled}
      onClick={onOpen}
      type="button"
    >
      <span>{value}</span>
      <span aria-hidden="true" className="edgeever-ai-picker-chevron" />
    </button>
  </div>
);

export const MobileSelectionAiPanel = ({
  locale,
  onApply,
  onChange,
  onClose,
  onGenerate,
  onRefine,
  onStop,
  panel,
  prompts,
}: {
  locale: MobileEditorLocale;
  onApply: (mode: "append" | "replace") => void;
  onChange: Dispatch<SetStateAction<MobileAiPanelState | null>>;
  onClose: () => void;
  onGenerate: () => void;
  onRefine: (instruction: string) => void;
  onStop: () => void;
  panel: MobileAiPanelState;
  prompts: AiPromptTemplate[];
}) => {
  const [picker, setPicker] = useState<MobileAiPickerKind | null>(null);
  const actionLabels: Record<AiAction, string> = getMobileEditorCopy(locale).ai.actions;
  const languageLabels: Record<AiTargetLanguage, string> = getMobileEditorCopy(locale).ai.languages;
  const toneLabels: Record<AiTone, string> = getMobileEditorCopy(locale).ai.tones;
  const update = (next: Partial<MobileAiPanelState>) => onChange((current) => (current ? { ...current, ...next } : current));
  const generateDisabled = panel.generating || (!panel.promptId && panel.action === "custom" && !panel.customInstruction.trim());
  const appendDisabled = panel.generating || !panel.output || panel.resultMode === "replace";
  const replaceDisabled = panel.generating || !panel.output || panel.resultMode === "append" || Boolean(panel.incomplete);
  const selectedPrompt = panel.promptId ? prompts.find((prompt) => prompt.id === panel.promptId) ?? null : null;

  const persistLastAction = (
    nextAction: AiAction,
    nextPromptId: string | null,
    nextTargetLanguage = panel.targetLanguage,
    nextTone = panel.tone,
  ) => {
    const prompt = nextPromptId ? prompts.find((item) => item.id === nextPromptId) : null;
    writeStoredAiAssistantLastActionPreference(
      panel.selection.wholeNote ? "wholeNote" : "selected",
      buildAiAssistantLastActionPreference({
        action: nextAction,
        promptId: nextPromptId,
        seedKey: prompt?.seedKey ?? null,
        targetLanguage: nextTargetLanguage,
        tone: nextTone,
      }),
    );
  };

  const selectPromptOrAction = (value: string) => {
    if (value.startsWith(AI_PROMPT_OPTION_PREFIX)) {
      const promptId = value.slice(AI_PROMPT_OPTION_PREFIX.length);
      const prompt = prompts.find((item) => item.id === promptId);
      if (!prompt) return;
      persistLastAction(prompt.action, prompt.id);
      update({
        action: prompt.action,
        promptId: prompt.id,
        parameterKind: prompt.parameterKind,
        resultMode: prompt.resultMode,
        output: "",
        incomplete: null,
        error: null,
      });
      return;
    }
    const action = value as AiAction;
    persistLastAction(action, null);
    update({
      action,
      promptId: null,
      parameterKind: fallbackPromptParameterKind(action),
      resultMode: fallbackPromptResultMode(action),
      output: "",
      incomplete: null,
      error: null,
    });
  };

  const pickerOptions: MobileAiPickerOption[] = picker === "action"
    ? (prompts.length > 0
      ? [
          ...prompts.map((prompt) => ({
            active: panel.promptId === prompt.id,
            label: prompt.name,
            value: `${AI_PROMPT_OPTION_PREFIX}${prompt.id}`,
          })),
          { active: !panel.promptId && panel.action === "custom", label: actionLabels.custom, value: "custom" },
        ]
      : (panel.selection.wholeNote ? AI_WHOLE_NOTE_ACTIONS : AI_SELECTED_TEXT_ACTIONS).map((action) => ({
          active: !panel.promptId && panel.action === action,
          label: actionLabels[action],
          value: action,
        })))
    : picker === "language"
      ? AI_TARGET_LANGUAGES.map((language) => ({
          active: panel.targetLanguage === language,
          label: languageLabels[language],
          value: language,
        }))
      : picker === "tone"
        ? AI_TONES.map((tone) => ({
            active: panel.tone === tone,
            label: toneLabels[tone],
            value: tone,
          }))
        : [];

  const pickerTitle = picker === "action"
    ? getMobileEditorCopy(locale).ai.chooseAction
    : picker === "language"
      ? getMobileEditorCopy(locale).ai.chooseTargetLanguage
      : getMobileEditorCopy(locale).ai.chooseTone;

  const choosePickerOption = (value: string) => {
    if (picker === "action") selectPromptOrAction(value);
    if (picker === "language") {
      const targetLanguage = value as AiTargetLanguage;
      persistLastAction(panel.action, panel.promptId, targetLanguage);
      update({ targetLanguage, output: "", error: null, incomplete: null });
    }
    if (picker === "tone") {
      const tone = value as AiTone;
      persistLastAction(panel.action, panel.promptId, panel.targetLanguage, tone);
      update({ tone, output: "", error: null, incomplete: null });
    }
    setPicker(null);
  };

  useEffect(() => {
    if (!picker) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPicker(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [picker]);

  return (
    <section
      aria-label={panel.selection.wholeNote
        ? getMobileEditorCopy(locale).ai.noteTitle
        : getMobileEditorCopy(locale).ai.selectionTitle}
      aria-modal="true"
      className="edgeever-ai-panel"
      role="dialog"
    >
      <header className="edgeever-ai-panel-header">
        <div>
          <strong>{panel.selection.wholeNote
            ? getMobileEditorCopy(locale).ai.noteTitle
            : getMobileEditorCopy(locale).ai.selectionTitle}</strong>
          <small>{panel.selection.wholeNote
            ? getMobileEditorCopy(locale).ai.noteScopeHint
            : getMobileEditorCopy(locale).ai.selectionScopeHint}</small>
        </div>
        <button aria-label={getMobileEditorCopy(locale).close} onClick={onClose} type="button">×</button>
      </header>
      <div className="edgeever-ai-panel-body">
        <MobileAiPickerField
          disabled={panel.generating}
          expanded={picker === "action"}
          label={getMobileEditorCopy(locale).ai.action}
          onOpen={() => setPicker("action")}
          value={selectedPrompt?.name ?? actionLabels[panel.action]}
        />
        {panel.parameterKind === "target-language" ? (
          <MobileAiPickerField
            disabled={panel.generating}
            expanded={picker === "language"}
            label={getMobileEditorCopy(locale).ai.targetLanguage}
            onOpen={() => setPicker("language")}
            value={languageLabels[panel.targetLanguage]}
          />
        ) : null}
        {panel.parameterKind === "tone" ? (
          <MobileAiPickerField
            disabled={panel.generating}
            expanded={picker === "tone"}
            label={getMobileEditorCopy(locale).ai.tone}
            onOpen={() => setPicker("tone")}
            value={toneLabels[panel.tone]}
          />
        ) : null}
        {!panel.promptId && panel.action === "custom" ? (
          <label>
            <span>{getMobileEditorCopy(locale).ai.instruction}</span>
            <textarea
              disabled={panel.generating}
              maxLength={2000}
              onChange={(event) => update({ customInstruction: event.target.value })}
              placeholder={getMobileEditorCopy(locale).ai.instructionPlaceholder}
              rows={3}
              value={panel.customInstruction}
            />
          </label>
        ) : null}
        <div className="edgeever-ai-result-heading">
          <span>{getMobileEditorCopy(locale).ai.draft}</span>
          {panel.generating ? <small>{getMobileEditorCopy(locale).ai.generating}</small> : null}
        </div>
        <div aria-live="polite" className="edgeever-ai-result">
          {panel.output || <span>{getMobileEditorCopy(locale).ai.draftPlaceholder}</span>}
        </div>
        {panel.output && !panel.generating ? (
          <label>
            <span>{getMobileEditorCopy(locale).ai.refineResult}</span>
            <div className="edgeever-ai-refine-row">
              <input
                maxLength={2000}
                onChange={(event) => update({ refineInstruction: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing && panel.refineInstruction.trim()) {
                    event.preventDefault();
                    onRefine(panel.refineInstruction);
                  }
                }}
                placeholder={getMobileEditorCopy(locale).ai.refinePlaceholder}
                value={panel.refineInstruction}
              />
              <button disabled={!panel.refineInstruction.trim()} onClick={() => onRefine(panel.refineInstruction)} type="button">
                {getMobileEditorCopy(locale).ai.refine}
              </button>
            </div>
          </label>
        ) : null}
        {panel.generating && panel.progress ? (
          <p aria-live="polite" className="edgeever-ai-progress">
            {getMobileEditorCopy(locale).ai.progressPart
              .replace("{{part}}", String(panel.progress.part))
              .replace("{{parts}}", String(panel.progress.parts))}
          </p>
        ) : null}
        {panel.incomplete && panel.output && !panel.generating ? (
          <p className="edgeever-ai-error" role="alert">
            {panel.incomplete === "truncated" && panel.incompleteParts?.length
              ? getMobileEditorCopy(locale).ai.incompleteParts.replace("{{parts}}", formatAiPartList(panel.incompleteParts, locale))
              : panel.incomplete === "truncated"
                ? getMobileEditorCopy(locale).ai.incompleteTruncated
                : panel.incomplete === "stopped"
                  ? getMobileEditorCopy(locale).ai.incompleteStopped
                  : getMobileEditorCopy(locale).ai.incompleteInterrupted}
          </p>
        ) : null}
        {panel.error ? <p className="edgeever-ai-error" role="alert">{panel.error}</p> : null}
      </div>
      <footer className="edgeever-ai-panel-footer">
        <div>
          <button disabled={appendDisabled} onClick={() => onApply("append")} type="button">
            {getMobileEditorCopy(locale).ai.insertAfter}
          </button>
          <button disabled={replaceDisabled} onClick={() => onApply("replace")} type="button">
            {getMobileEditorCopy(locale).ai.replaceSelection}
          </button>
        </div>
        {panel.generating ? (
          <button className="is-primary" onClick={onStop} type="button">{getMobileEditorCopy(locale).ai.stop}</button>
        ) : (
          <button className="is-primary" disabled={generateDisabled} onClick={onGenerate} type="button">
            {panel.output ? getMobileEditorCopy(locale).ai.regenerate : getMobileEditorCopy(locale).ai.generate}
          </button>
        )}
      </footer>
      {picker ? (
        <div className="edgeever-ai-picker-backdrop" onClick={() => setPicker(null)} role="presentation">
          <section
            aria-label={pickerTitle}
            aria-modal="true"
            className="edgeever-ai-picker-sheet"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div aria-hidden="true" className="edgeever-ai-picker-handle" />
            <header className="edgeever-ai-picker-header">
              <strong>{pickerTitle}</strong>
              <button aria-label={getMobileEditorCopy(locale).close} onClick={() => setPicker(null)} type="button">×</button>
            </header>
            <div aria-label={pickerTitle} className="edgeever-ai-picker-options" role="radiogroup">
              {pickerOptions.map((option) => (
                <button
                  aria-checked={option.active}
                  autoFocus={option.active}
                  className={option.active ? "is-selected" : undefined}
                  key={option.value}
                  onClick={() => choosePickerOption(option.value)}
                  role="radio"
                  type="button"
                >
                  <span>{option.label}</span>
                  <span aria-hidden="true" className="edgeever-ai-picker-check">✓</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
};
