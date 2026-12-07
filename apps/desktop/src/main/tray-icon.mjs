import { join } from "node:path";

export const trayIconPath = ({
  isPackaged,
  platform,
  projectRoot,
  resourcesPath,
}) => {
  if (platform === "darwin") {
    return isPackaged
      ? join(resourcesPath, "tray", "trayTemplate.png")
      : join(projectRoot, "apps/desktop/assets/trayTemplate.png");
  }

  return isPackaged
    ? join(resourcesPath, "tray", "tray.png")
    : join(projectRoot, "apps/desktop/assets/tray.png");
};
