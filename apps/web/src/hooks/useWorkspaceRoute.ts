import { useCallback, useMemo } from "react";
import { useLocation, useNavigate, type NavigateOptions } from "react-router";
import {
  buildWorkspaceEditorUrl,
  resolveWorkspaceRoute,
  WORKSPACE_AI_PROMPTS_PATH,
  WORKSPACE_ASSETS_PATH,
  WORKSPACE_EXECUTION_CENTER_PATH,
  WORKSPACE_HOME_PATH,
  WORKSPACE_PLUGINS_PATH,
  WORKSPACE_SETTINGS_PATH,
  WORKSPACE_TAGS_PATH,
  WORKSPACE_TEMPLATES_PATH,
  WORKSPACE_WORKBENCH_PATH,
  type WorkspaceEditorLocation,
  type WorkspaceRouteState,
} from "@/lib/workspace-url";

export {
  buildWorkspaceEditorUrl,
  resolveWorkspaceRoute,
  WORKSPACE_AI_PROMPTS_PATH,
  WORKSPACE_ASSETS_PATH,
  WORKSPACE_EXECUTION_CENTER_PATH,
  WORKSPACE_HOME_PATH,
  WORKSPACE_PLUGINS_PATH,
  WORKSPACE_SETTINGS_PATH,
  WORKSPACE_TAGS_PATH,
  WORKSPACE_TEMPLATES_PATH,
  WORKSPACE_WORKBENCH_PATH,
  type WorkspaceEditorLocation,
  type WorkspaceRouteState,
};

export const useWorkspaceRoute = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const route = useMemo(
    () => resolveWorkspaceRoute(location.pathname, location.search),
    [location.pathname, location.search],
  );

  const navigateTo = useCallback((url: string, options?: NavigateOptions) => {
    if (url !== route.rawUrl) navigate(url, options);
  }, [navigate, route.rawUrl]);

  const navigateHome = useCallback((options?: NavigateOptions) => {
    if (route.pathname !== WORKSPACE_HOME_PATH || route.search) navigate(WORKSPACE_HOME_PATH, options);
  }, [navigate, route.pathname, route.search]);

  return {
    route,
    navigateTo,
    navigateHome,
  };
};
