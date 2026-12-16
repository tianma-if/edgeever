import type { InternalSharePermission } from "@edgeever/shared";
import { Eye, EyeOff, MapPin, MapPinOff, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ShareDialogSettingSwitch } from "./ShareDialogFrame";
import { ShareExpiryControls } from "./ShareExpiryControls";

const PERMISSION_OPTIONS = [
  {
    value: "read",
    labelKey: "sharing.internalPermissionRead",
    hintKey: "sharing.internalPermissionReadHint",
  },
  {
    value: "download",
    labelKey: "sharing.internalPermissionDownload",
    hintKey: "sharing.internalPermissionDownloadHint",
  },
] as const;

export const InternalSharePermissionControl = ({
  value,
  disabled = false,
  onChange,
}: {
  value: InternalSharePermission;
  disabled?: boolean;
  onChange: (permission: InternalSharePermission) => void;
}) => {
  const { t } = useTranslation();
  return (
    <div
      className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
      role="group"
      aria-label={t("sharing.internalPermissionLabel")}
    >
      {PERMISSION_OPTIONS.map((option) => (
        <Tooltip key={option.value}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-pressed={value === option.value}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60",
                value === option.value
                  ? "bg-card text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900",
              )}
            >
              {t(option.labelKey)}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{t(option.hintKey)}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
};

export const InternalShareSettingsFields = ({
  permission,
  onPermissionChange,
  expiresAt,
  expiryExpired = false,
  expiryInvalid = false,
  onExpiresAtChange,
  trackViews,
  onTrackViewsChange,
  showLocation,
  onShowLocationChange,
  busy = false,
  className,
}: {
  permission: InternalSharePermission;
  onPermissionChange: (permission: InternalSharePermission) => void;
  expiresAt: string | null;
  expiryExpired?: boolean;
  expiryInvalid?: boolean;
  onExpiresAtChange: (expiresAt: string | null) => void;
  trackViews: boolean;
  onTrackViewsChange: (enabled: boolean) => void;
  showLocation: boolean;
  onShowLocationChange: (enabled: boolean) => void;
  busy?: boolean;
  className?: string;
}) => {
  const { t } = useTranslation();
  return (
    <div className={cn("space-y-3", className)}>
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
          <ShieldCheck className="h-3.5 w-3.5 text-slate-500" />
          <span>{t("sharing.internalPermissionLabel")}</span>
        </div>
        <InternalSharePermissionControl
          value={permission}
          disabled={busy}
          onChange={onPermissionChange}
        />
      </div>
      <ShareExpiryControls
        expiresAt={expiresAt}
        expired={expiryExpired}
        busy={busy}
        invalid={expiryInvalid}
        onChange={onExpiresAtChange}
      />
      <ShareDialogSettingSwitch
        icon={trackViews ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        label={t("sharing.trackViews")}
        hint={t("sharing.trackViewsHint")}
        checked={trackViews}
        disabled={busy}
        onCheckedChange={onTrackViewsChange}
      />
      <ShareDialogSettingSwitch
        icon={showLocation ? <MapPin className="h-4 w-4" /> : <MapPinOff className="h-4 w-4" />}
        label={t("sharing.locationVisibility")}
        hint={t("sharing.locationVisibilityHint")}
        checked={showLocation}
        disabled={busy}
        onCheckedChange={onShowLocationChange}
      />
    </div>
  );
};