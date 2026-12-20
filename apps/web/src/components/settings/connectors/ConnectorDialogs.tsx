import type { FormEvent } from "react";
import type { ConnectorBrowseItem, ConnectorManifest } from "@edgeever/connectors";
import type {
  ConnectorBindingDirection,
  ConnectorBindingSummary,
  ConnectorRecordSummary,
  Notebook,
} from "@edgeever/shared";
import { AlertTriangle, CheckCircle2, Loader2, Monitor, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { canExecuteConnectorHere, isDesktopOnlyConnector } from "@/lib/connector-runner";
import type { InitialSyncPolicy } from "@/lib/connector-setup";
import { ConnectorProviderIcon } from "../ConnectorProviderIcon";
import {
  ConnectorSchemaField,
  pickBilingualText,
  SCHEDULE_PRESETS,
} from "./connector-form-helpers";

export type ConnectorEditDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  flow: "create" | "edit";
  editingConnector: ConnectorRecordSummary | null;
  manifests: ConnectorManifest[];
  activeManifest?: ConnectorManifest;
  selectedProviderId: string;
  onSelectProvider: (providerId: string) => void;
  connectorName: string;
  onConnectorNameChange: (value: string) => void;
  configValues: Record<string, string | boolean>;
  onConfigValueChange: (key: string, value: string | boolean) => void;
  secretValues: Record<string, string>;
  onSecretValueChange: (key: string, value: string) => void;
  connectorEnabled: boolean;
  onConnectorEnabledChange: (value: boolean) => void;
  formError: string | null;
  isSubmitting: boolean;
  submittingPhase: "saving" | "verifying" | null;
  useZhContent: boolean;
  onSubmit: (event: FormEvent) => void;
};

export function ConnectorEditDialog({
  open,
  onOpenChange,
  flow,
  editingConnector,
  manifests,
  activeManifest,
  selectedProviderId,
  onSelectProvider,
  connectorName,
  onConnectorNameChange,
  configValues,
  onConfigValueChange,
  secretValues,
  onSecretValueChange,
  connectorEnabled,
  onConnectorEnabledChange,
  formError,
  isSubmitting,
  submittingPhase,
  useZhContent,
  onSubmit,
}: ConnectorEditDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {flow === "edit" ? t("connectors.editTitle") : t("connectors.addTitle")}
          </DialogTitle>
          <DialogDescription>{t("connectors.dialogDescription")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          {flow === "create" && !editingConnector ? (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">{t("connectors.provider")}</label>
              <Select value={selectedProviderId} onValueChange={onSelectProvider}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {manifests.map((manifest) => (
                    <SelectItem key={manifest.id} value={manifest.id}>
                      <span className="inline-flex items-center gap-2">
                        <ConnectorProviderIcon
                          providerId={manifest.id}
                          category={manifest.category}
                          className="size-4"
                        />
                        <span>{pickBilingualText(useZhContent, manifest.name, manifest.nameZh)}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {flow === "create" && activeManifest && !canExecuteConnectorHere(activeManifest) && isDesktopOnlyConnector(activeManifest) ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>{t("connectors.onboarding.desktopOnlyCreateHint")}</span>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700">{t("connectors.name")} *</label>
            <Input
              required
              value={connectorName}
              onChange={(event) => onConnectorNameChange(event.target.value)}
            />
          </div>

          {activeManifest?.credentialFields.map((field) => (
            <ConnectorSchemaField
              key={field.key}
              field={field}
              useZhContent={useZhContent}
              values={configValues}
              onChange={onConfigValueChange}
              secretState={{
                values: secretValues,
                onChange: onSecretValueChange,
                configuredKeys: editingConnector?.configuredSecretKeys ?? [],
              }}
            />
          ))}

          <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
            <span className="text-xs font-medium text-slate-700">{t("connectors.enabled")}</span>
            <Switch checked={connectorEnabled} onCheckedChange={onConnectorEnabledChange} />
          </div>

          {formError ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
              {formError}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="solid" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              {submittingPhase === "verifying"
                ? t("connectors.onboarding.verifyingButton")
                : flow === "create" && activeManifest
                  ? (canExecuteConnectorHere(activeManifest)
                    ? t("connectors.onboarding.saveAndVerifyButton")
                    : t("connectors.onboarding.saveAndConfigureButton"))
                  : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type ConnectorBindingDialogProps = {
  connector: ConnectorRecordSummary | null;
  manifest?: ConnectorManifest | null;
  onboardingMeta: { verifiedAccount: string | null; desktopPending: boolean } | null;
  editingBinding: ConnectorBindingSummary | null;
  notebooks: Notebook[];
  bindingName: string;
  onBindingNameChange: (value: string) => void;
  bindingDirection: ConnectorBindingDirection;
  onBindingDirectionChange: (value: ConnectorBindingDirection) => void;
  bindingPushNewLocalMemos: boolean;
  onBindingPushNewLocalMemosChange: (value: boolean) => void;
  bindingNotebookId: string;
  onBindingNotebookIdChange: (value: string) => void;
  bindingTagsInput: string;
  onBindingTagsInputChange: (value: string) => void;
  bindingFieldValues: Record<string, string | boolean>;
  onBindingFieldValueChange: (key: string, value: string | boolean) => void;
  schedulePreset: string;
  onSchedulePresetChange: (value: string) => void;
  customCron: string;
  onCustomCronChange: (value: string) => void;
  bindingEnabled: boolean;
  onBindingEnabledChange: (value: boolean) => void;
  runInitialSync: boolean;
  onRunInitialSyncChange: (value: boolean) => void;
  initialSyncPolicy: InitialSyncPolicy;
  showFeishuMissingScopeHint: boolean;
  bindingError: string | null;
  isSubmitting: boolean;
  isDesktop: boolean;
  useZhContent: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
};

export function ConnectorBindingDialog({
  connector,
  manifest,
  onboardingMeta,
  editingBinding,
  notebooks,
  bindingName,
  onBindingNameChange,
  bindingDirection,
  onBindingDirectionChange,
  bindingPushNewLocalMemos,
  onBindingPushNewLocalMemosChange,
  bindingNotebookId,
  onBindingNotebookIdChange,
  bindingTagsInput,
  onBindingTagsInputChange,
  bindingFieldValues,
  onBindingFieldValueChange,
  schedulePreset,
  onSchedulePresetChange,
  customCron,
  onCustomCronChange,
  bindingEnabled,
  onBindingEnabledChange,
  runInitialSync,
  onRunInitialSyncChange,
  initialSyncPolicy,
  showFeishuMissingScopeHint,
  bindingError,
  isSubmitting,
  isDesktop,
  useZhContent,
  onClose,
  onSubmit,
}: ConnectorBindingDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(connector)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editingBinding
              ? t("connectors.bindings.editTitle")
              : onboardingMeta
                ? t("connectors.onboarding.bindingTitle")
                : t("connectors.bindings.addTitle")}
          </DialogTitle>
          <DialogDescription>{t("connectors.bindings.dialogDescription")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          {onboardingMeta ? (
            onboardingMeta.desktopPending ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>{t("connectors.onboarding.bindingDesktopPendingBanner")}</span>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-700" />
                <span>
                  {t("connectors.onboarding.bindingVerifiedBanner", {
                    account: onboardingMeta.verifiedAccount || connector?.name || "",
                  })}
                </span>
              </div>
            )
          ) : null}

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700">{t("connectors.bindings.name")} *</label>
            <Input required value={bindingName} onChange={(event) => onBindingNameChange(event.target.value)} />
          </div>

          {manifest?.capabilities.includes("push") ? (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">{t("connectors.bindings.direction")}</label>
              <Select
                value={bindingDirection}
                onValueChange={(value) => {
                  const next = value as ConnectorBindingDirection;
                  onBindingDirectionChange(next);
                  if (!editingBinding && next === "bidirectional" && !schedulePreset) {
                    onSchedulePresetChange("*/30 * * * *");
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {manifest.capabilities.includes("pull") ? (
                    <SelectItem value="pull">{t("connectors.bindings.directionPull")}</SelectItem>
                  ) : null}
                  {manifest.capabilities.includes("pull") ? (
                    <SelectItem value="bidirectional">{t("connectors.bindings.directionBidirectional")}</SelectItem>
                  ) : null}
                  <SelectItem value="push">{t("connectors.bindings.directionPush")}</SelectItem>
                </SelectContent>
              </Select>
              {bindingDirection === "bidirectional" || bindingDirection === "push" ? (
                <p className="text-[11px] text-slate-500">
                  {t("connectors.bindings.bidirectionalHint")}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700">{t("connectors.bindings.notebook")} *</label>
            <Select value={bindingNotebookId} onValueChange={onBindingNotebookIdChange}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {notebooks.map((nb) => (
                  <SelectItem key={nb.id} value={nb.id}>{nb.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700">{t("connectors.bindings.defaultTags")}</label>
            <Input
              value={bindingTagsInput}
              placeholder="notion, inbox"
              onChange={(event) => onBindingTagsInputChange(event.target.value)}
            />
          </div>

          {manifest?.bindingFields.map((field) => (
            <ConnectorSchemaField
              key={field.key}
              field={field}
              useZhContent={useZhContent}
              values={bindingFieldValues}
              onChange={onBindingFieldValueChange}
            />
          ))}

          {showFeishuMissingScopeHint ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
              <span>{t("connectors.onboarding.feishuScopeHint")}</span>
            </div>
          ) : null}

          {(bindingDirection === "push" || bindingDirection === "bidirectional") && manifest?.capabilities.includes("push") ? (
            <>
              {(manifest.pushTargetFields ?? [])
                .filter((field) => !manifest.bindingFields.some((existing) => existing.key === field.key))
                .map((field) => (
                  <ConnectorSchemaField
                    key={field.key}
                    field={field}
                    useZhContent={useZhContent}
                    values={bindingFieldValues}
                    onChange={onBindingFieldValueChange}
                  />
                ))}
              <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
                <div className="space-y-0.5">
                  <span className="block text-xs font-medium text-slate-700">
                    {t("connectors.bindings.pushNewLocalMemos")}
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    {t("connectors.bindings.pushNewLocalMemosHint")}
                  </span>
                </div>
                <Switch checked={bindingPushNewLocalMemos} onCheckedChange={onBindingPushNewLocalMemosChange} />
              </div>
            </>
          ) : null}

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700">{t("connectors.schedule.label")}</label>
            <Select value={schedulePreset} onValueChange={onSchedulePresetChange}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SCHEDULE_PRESETS.map((preset) => (
                  <SelectItem key={preset.value || "manual"} value={preset.value}>
                    {t(preset.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {schedulePreset === "custom" ? (
              <Input
                value={customCron}
                placeholder="0 */2 * * *"
                onChange={(event) => onCustomCronChange(event.target.value)}
              />
            ) : null}
            <p className="text-[11px] text-slate-500">
              {isDesktop
                ? t("connectors.schedule.desktopBoundHint")
                : t("connectors.schedule.requiresDesktopHint")}
            </p>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
            <span className="text-xs font-medium text-slate-700">{t("connectors.enabled")}</span>
            <Switch checked={bindingEnabled} onCheckedChange={onBindingEnabledChange} />
          </div>

          {!editingBinding ? (
            <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
              <div className="space-y-0.5">
                <span className="block text-xs font-medium text-slate-700">
                  {initialSyncPolicy.reason === "safe-pull-only"
                    ? t("connectors.bindings.runInitialSyncSafeLabel")
                    : t("connectors.bindings.runInitialSyncLabel")}
                </span>
                <span className="block text-[11px] leading-relaxed text-slate-500">
                  {initialSyncPolicy.reason === "safe-pull-only"
                    ? t("connectors.bindings.runInitialSyncSafeHint")
                    : initialSyncPolicy.reason === "push-only"
                      ? t("connectors.bindings.runInitialSyncPushSkippedHint")
                      : initialSyncPolicy.reason === "desktop-required"
                        ? t("connectors.bindings.runInitialSyncDesktopOnlyHint")
                        : initialSyncPolicy.reason === "disabled"
                          ? t("connectors.bindings.runInitialSyncDisabledHint")
                          : t("connectors.bindings.runInitialSyncHint")}
                </span>
              </div>
              <Switch
                checked={initialSyncPolicy.canAutoSync && runInitialSync}
                disabled={!initialSyncPolicy.canAutoSync}
                onCheckedChange={onRunInitialSyncChange}
              />
            </div>
          ) : null}

          {bindingError ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
              {bindingError}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="solid" disabled={isSubmitting || !bindingNotebookId}>
              {isSubmitting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              {!editingBinding && initialSyncPolicy.canAutoSync && runInitialSync
                ? t("connectors.bindings.saveAndSync")
                : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type ConnectorBrowseDialogProps = {
  connector: ConnectorRecordSummary | null;
  query: string;
  onQueryChange: (value: string) => void;
  items: ConnectorBrowseItem[];
  loading: boolean;
  error: string | null;
  selectedIds: Set<string>;
  onToggleItem: (id: string, checked: boolean) => void;
  notebookId: string;
  onNotebookIdChange: (value: string) => void;
  notebooks: Notebook[];
  importing: boolean;
  onRefresh: () => void;
  onImport: () => void;
  onClose: () => void;
};

export function ConnectorBrowseDialog({
  connector,
  query,
  onQueryChange,
  items,
  loading,
  error,
  selectedIds,
  onToggleItem,
  notebookId,
  onNotebookIdChange,
  notebooks,
  importing,
  onRefresh,
  onImport,
  onClose,
}: ConnectorBrowseDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(connector)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {t("connectors.browse.title", { name: connector?.name ?? "" })}
          </DialogTitle>
          <DialogDescription>{t("connectors.browse.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex gap-2">
            <Input
              value={query}
              placeholder={t("connectors.browse.searchPlaceholder")}
              onChange={(event) => onQueryChange(event.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={loading || !connector}
              onClick={onRefresh}
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </Button>
          </div>

          {error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
              {error}
            </div>
          ) : null}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("connectors.loading")}
            </div>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">{t("connectors.browse.empty")}</p>
          ) : (
            <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {items.map((item) => {
                const checked = selectedIds.has(item.id);
                return (
                  <div key={item.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      {item.selectable ? (
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(value) => onToggleItem(item.id, Boolean(value))}
                        />
                      ) : null}
                      <div className="truncate">
                        <span className="font-medium text-slate-900">{item.title}</span>
                        {item.updatedAt ? (
                          <span className="ml-2 text-[11px] text-slate-400">
                            {new Date(item.updatedAt).toLocaleDateString()}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[10px]">{item.kind}</Badge>
                  </div>
                );
              })}
            </div>
          )}

          {selectedIds.size > 0 ? (
            <div className="flex items-center gap-2 pt-2">
              <span className="shrink-0 text-xs text-slate-600">{t("connectors.bindings.notebook")}:</span>
              <Select value={notebookId} onValueChange={onNotebookIdChange}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {notebooks.map((nb) => (
                    <SelectItem key={nb.id} value={nb.id}>{nb.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.close")}
          </Button>
          {selectedIds.size > 0 ? (
            <Button variant="solid" disabled={importing || !notebookId} onClick={onImport}>
              {importing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              {t("connectors.browse.importSelected", { count: selectedIds.size })}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
