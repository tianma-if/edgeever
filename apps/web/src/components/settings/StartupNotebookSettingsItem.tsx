import { BookOpenText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { STARTUP_NOTEBOOK_MODES, type Notebook, type StartupNotebookMode, type StartupNotebookPreference } from "@edgeever/shared";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getNotebookMoveOptions } from "@/lib/app-helpers";
import { SETTINGS_ITEM_DESCRIPTION_CLASSNAME, SETTINGS_ITEM_ICON_CLASSNAME, SETTINGS_ITEM_TITLE_CLASSNAME } from "./settings-ui";

export type StartupNotebookSettingsProps = {
  preference: StartupNotebookPreference;
  notebooks: Notebook[] | undefined;
  onChange: (preference: StartupNotebookPreference) => void;
  saveFailed: boolean;
};

export const StartupNotebookSettingsItem = ({ preference, notebooks, onChange, saveFailed }: StartupNotebookSettingsProps) => {
  const { t } = useTranslation();
  const options = notebooks ? getNotebookMoveOptions(notebooks) : [];
  const selected = options.find(({ id }) => id === preference.notebookId);
  const missing = Boolean(notebooks && preference.notebookId && !selected);

  return (
    <div className="flex min-h-16 flex-col items-start gap-3 px-4 py-3 sm:flex-row sm:justify-between sm:gap-4">
      <div className="flex min-w-0 items-start gap-3 sm:pt-2">
        <BookOpenText className={SETTINGS_ITEM_ICON_CLASSNAME} />
        <div className="min-w-0">
          <div className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("settings.startupNotebook.title")}</div>
          {saveFailed && <p role="alert" className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{t("settings.startupNotebook.saveFailed")}</p>}
        </div>
      </div>
      <div className="grid w-full min-w-0 shrink-0 gap-2 sm:w-80">
        <Select value={preference.mode} onValueChange={(mode: StartupNotebookMode) => onChange({ ...preference, mode })}>
          <SelectTrigger aria-label={t("settings.startupNotebook.title")} className="h-9 bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STARTUP_NOTEBOOK_MODES.map((mode) => <SelectItem key={mode} value={mode}>{t(`settings.startupNotebook.${mode}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        {preference.mode === "specific" && (
          <>
            <Select
              disabled={!options.length}
              value={selected?.id ?? ""}
              onValueChange={(notebookId) => onChange({ ...preference, notebookId })}
            >
              <SelectTrigger aria-label={t("settings.startupNotebook.chooseNotebook")} className="h-9 bg-card">
                <SelectValue placeholder={t("settings.startupNotebook.chooseNotebook")}>{selected?.name}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {options.map(({ id, selectLabel }) => <SelectItem key={id} value={id}>{selectLabel}</SelectItem>)}
              </SelectContent>
            </Select>
            {missing && <p className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{t("settings.startupNotebook.missing")}</p>}
          </>
        )}
      </div>
    </div>
  );
};
