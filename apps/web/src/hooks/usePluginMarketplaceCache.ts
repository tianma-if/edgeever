import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isBrowserOffline } from "@/lib/network-status";
import { communityRegistryInstanceKey } from "@/lib/plugins/community-registry";
import {
  PLUGIN_MARKETPLACE_INITIAL_REFRESH_DELAY_MS,
  PLUGIN_MARKETPLACE_REFRESH_INTERVAL_MS,
  pluginMarketplaceCacheController,
  type PluginMarketplaceCacheController,
  type PluginRevocationEnforcer,
} from "@/lib/plugins/plugin-marketplace-cache";

export const usePluginMarketplaceCache = ({
  enabled,
  host,
  controller = pluginMarketplaceCacheController,
}: {
  enabled: boolean;
  host: PluginRevocationEnforcer;
  controller?: PluginMarketplaceCacheController;
}) => {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const instanceKey = communityRegistryInstanceKey();

    void controller.warmLocalCache(queryClient, { host, instanceKey }).catch(() => undefined);

    const refreshIfDue = () => {
      if (!active || document.visibilityState === "hidden" || isBrowserOffline()) return;
      void controller.refresh(queryClient, { force: false, host, instanceKey }).catch(() => undefined);
    };

    const initialTimerId = window.setTimeout(refreshIfDue, PLUGIN_MARKETPLACE_INITIAL_REFRESH_DELAY_MS);
    const intervalId = window.setInterval(refreshIfDue, PLUGIN_MARKETPLACE_REFRESH_INTERVAL_MS);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshIfDue();
    };

    window.addEventListener("focus", refreshIfDue);
    window.addEventListener("online", refreshIfDue);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      active = false;
      window.clearTimeout(initialTimerId);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshIfDue);
      window.removeEventListener("online", refreshIfDue);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [controller, enabled, host, queryClient]);
};
