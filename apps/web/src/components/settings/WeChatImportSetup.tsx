import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { WeChatIcon } from "@/components/WeChatIcon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type SetupActions = {
  checkStatus: NonNullable<EdgeEverDesktopBridge["wechatShareExtensionStatus"]>;
  openSettings: NonNullable<EdgeEverDesktopBridge["openWeChatShareSettings"]>;
};

export const WeChatImportSetupNotice = () => {
  const { t } = useTranslation();
  const { claimWeChatShareSetup, openWeChatShareSettings } = window.edgeeverDesktop ?? {};
  const claim = useRef<Promise<boolean> | null>(null);
  const [visible, setVisible] = useState(false);
  const [settingsAction, setSettingsAction] = useState<"opening" | "failed" | null>(null);

  useEffect(() => {
    if (!claimWeChatShareSetup || !openWeChatShareSettings) return;
    let active = true;
    const checkOnFocus = () => {
      if (!document.hasFocus()) return;
      window.removeEventListener("focus", checkOnFocus);
      claim.current ??= claimWeChatShareSetup().catch(() => false);
      void claim.current.then((shouldOffer) => {
        if (active && shouldOffer) setVisible(true);
      });
    };
    window.addEventListener("focus", checkOnFocus);
    checkOnFocus();
    return () => {
      active = false;
      window.removeEventListener("focus", checkOnFocus);
    };
  }, [claimWeChatShareSetup, openWeChatShareSettings]);

  if (!visible || !openWeChatShareSettings) return null;
  const handleOpenSettings = async () => {
    setSettingsAction("opening");
    const opened = await openWeChatShareSettings().catch(() => false);
    if (opened) setVisible(false);
    else setSettingsAction("failed");
  };

  return (
    <aside data-mac-top-banner="true" aria-label={t("wechatImportSetup.title")} className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-card px-4 py-2 text-card-foreground">
      <div className="flex items-start gap-3" role="status">
        <WeChatIcon className="mt-0.5 size-5 shrink-0" />
        <div>
          <p className="text-sm font-semibold">{t("wechatImportSetup.title")}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("wechatImportSetup.onboardingHint")}</p>
        </div>
      </div>
      <div className="ml-auto flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setVisible(false)}>{t("common.close")}</Button>
        <Button type="button" size="sm" variant="solid" disabled={settingsAction === "opening"} onClick={handleOpenSettings}>
          {t(settingsAction === "opening" ? "common.processing" : "wechatImportSetup.openSettings")}
        </Button>
      </div>
      {settingsAction === "failed" && (
        <p className="w-full text-xs leading-5 text-destructive" role="alert">{t("wechatImportSetup.settingsHint")}</p>
      )}
    </aside>
  );
};

export const WeChatImportSetup = (actions: SetupActions) => {
  const { t } = useTranslation();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="h-auto min-h-9 justify-start gap-2.5 px-3 py-2 text-xs font-medium">
          <WeChatIcon className="size-4 shrink-0" />
          {t("wechatImportSetup.title")}
          <ChevronRight aria-hidden="true" className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100%_-_2rem)] max-w-md" showCloseButton={false}>
        <WeChatImportInstructions {...actions} />
      </DialogContent>
    </Dialog>
  );
};

export const WindowsWeChatImportGuide = () => {
  const { t } = useTranslation();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="h-auto min-h-9 justify-start gap-2.5 px-3 py-2 text-xs font-medium">
          <WeChatIcon className="size-4 shrink-0" />
          {t("wechatImportSetup.title")}
          <ChevronRight aria-hidden="true" className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100%_-_2rem)] max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t("wechatImportSetup.title")}</DialogTitle>
          <DialogDescription className="text-sm leading-5">{t("wechatImportSetup.windowsInstructions")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">{t("common.close")}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const WeChatImportInstructions = ({ checkStatus, openSettings }: SetupActions) => {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Awaited<ReturnType<typeof checkStatus>> | null>(null);
  const [settingsAction, setSettingsAction] = useState<"opening" | "failed" | null>(null);

  useEffect(() => {
    let latestCheck = 0;
    const refresh = async () => {
      const check = ++latestCheck;
      const result = await checkStatus().catch(() => "check-settings" as const);
      if (check === latestCheck) setStatus(result);
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      latestCheck++;
      window.removeEventListener("focus", refresh);
    };
  }, [checkStatus]);

  const handleOpenSettings = async () => {
    setSettingsAction("opening");
    const opened = await openSettings().catch(() => false);
    setSettingsAction(opened ? null : "failed");
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("wechatImportSetup.title")}</DialogTitle>
        <DialogDescription className="text-sm leading-5">{t("wechatImportSetup.instructions")}</DialogDescription>
      </DialogHeader>
      <div className="text-sm leading-5 text-muted-foreground" role="status">
        {status === null && t("wechatImportSetup.checking")}
        {status === "enabled" && t("wechatImportSetup.enabled")}
        {status === "check-settings" && t("wechatImportSetup.settingsHint")}
        {status === "unavailable" && t("wechatImportSetup.unavailable")}
      </div>
      {status === "check-settings" && settingsAction === "failed" && (
        <p className="text-sm text-destructive" role="alert">{t("wechatImportSetup.openFailed")}</p>
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">{t("common.close")}</Button>
        </DialogClose>
        {status === "check-settings" && (
          <Button type="button" variant="solid" disabled={settingsAction === "opening"} onClick={handleOpenSettings}>
            {t(settingsAction === "opening" ? "common.processing" : "wechatImportSetup.openSettings")}
          </Button>
        )}
      </DialogFooter>
    </>
  );
};
