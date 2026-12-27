import { Sigma } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import { readNumericInlineMath, writeNumericInlineMath } from "@/lib/numeric-inline-math";
import {
  SETTINGS_ITEM_DESCRIPTION_CLASSNAME,
  SETTINGS_ITEM_ICON_CLASSNAME,
  SETTINGS_ITEM_TITLE_CLASSNAME,
} from "./settings-ui";

export const NumericInlineMathSettingsItem = () => {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(readNumericInlineMath);
  return (
    <div className="flex min-h-16 items-center justify-between gap-4 px-4 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <Sigma className={SETTINGS_ITEM_ICON_CLASSNAME} />
        <div>
          <div className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("settings.numericInlineMathTitle")}</div>
          <div className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{t("settings.numericInlineMathDescription")}</div>
        </div>
      </div>
      <Switch
        checked={enabled}
        aria-label={t("settings.numericInlineMathTitle")}
        onCheckedChange={(next) => {
          writeNumericInlineMath(next);
          setEnabled(next);
        }}
      />
    </div>
  );
};
