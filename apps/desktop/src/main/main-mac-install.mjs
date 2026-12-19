import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { desktopDialogCopy } from "./desktop-copy.mjs";
import { restrictFile } from "./file-permissions.mjs";
import {
  isMountedDiskImageVolume,
  isMountedInstallerPath,
  mountedInstallerCandidates,
} from "./installation-location.mjs";

const execFileAsync = (command, argumentsList) => new Promise((resolve, reject) => {
  execFile(command, argumentsList, { encoding: "utf8" }, (error, stdout, stderr) => {
    if (error) {
      error.stderr = stderr;
      reject(error);
      return;
    }
    resolve({ stdout, stderr });
  });
});

/**
 * Force Dock to use our multi-resolution app icon. Bundle Info.plist is still
 * the primary source; this covers cases where Launch Services/Dock cache a
 * blank tile after overwrite installs.
 */
export const applyMacDockIcon = ({ app, nativeImage, projectRoot }) => {
  if (process.platform !== "darwin" || !app.dock) return;
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, "icon.icns"), join(process.resourcesPath, "icon.png")]
    : [
        join(projectRoot, "apps/desktop/assets/icon.icns"),
        join(projectRoot, "apps/desktop/assets/icon.png"),
        join(projectRoot, "apps/web/public/pwa-512x512.png"),
      ];
  for (const iconPath of candidates) {
    if (!existsSync(iconPath)) continue;
    const image = nativeImage.createFromPath(iconPath);
    if (!image.isEmpty()) {
      app.dock.setIcon(image);
      return;
    }
  }
};

export const promptMoveFromMountedInstaller = async ({ app, dialog, writeDiagnostic }) => {
  if (!app.isPackaged || !isMountedInstallerPath(app.getAppPath())) return false;
  const copy = desktopDialogCopy(app.getLocale());
  const result = await dialog.showMessageBox({
    type: "info",
    title: copy.installTitle,
    message: copy.installMessage,
    detail: copy.installDetail,
    buttons: [copy.installAndLaunch, copy.cancel],
    defaultId: 0,
    cancelId: 1,
  });
  if (result.response !== 0) {
    app.quit();
    return true;
  }
  try {
    const moved = app.moveToApplicationsFolder({
      conflictHandler: (conflictType) => conflictType !== "existsAndRunning",
    });
    if (moved) return true;
  } catch (error) {
    void writeDiagnostic("installation.move-failed", { message: error.message });
  }
  await dialog.showMessageBox({
    type: "error",
    title: copy.installFailedTitle,
    message: copy.installFailedMessage,
    buttons: [copy.ok],
  });
  app.quit();
  return true;
};

export const ejectMountedMacInstallers = async ({ app, writeDiagnostic }) => {
  if (!app.isPackaged || process.platform !== "darwin" || isMountedInstallerPath(app.getAppPath())) return;

  let volumeNames;
  let diskImageInfo;
  try {
    const entries = await readdir("/Volumes", { withFileTypes: true });
    volumeNames = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    ({ stdout: diskImageInfo } = await execFileAsync("/usr/bin/hdiutil", ["info"]));
  } catch (error) {
    void writeDiagnostic("installation.volume-scan-failed", { message: error.message });
    return;
  }

  for (const candidate of mountedInstallerCandidates(volumeNames)) {
    if (!isMountedDiskImageVolume(diskImageInfo, candidate.volumePath)) continue;
    const infoPlist = join(candidate.appPath, "Contents", "Info.plist");
    if (!existsSync(infoPlist)) continue;
    try {
      const { stdout } = await execFileAsync("/usr/bin/plutil", [
        "-extract",
        "CFBundleIdentifier",
        "raw",
        "-o",
        "-",
        infoPlist,
      ]);
      if (stdout.trim() !== "org.edgeever.desktop") continue;
      let ejectError;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          await execFileAsync("/usr/sbin/diskutil", ["eject", candidate.volumePath]);
          ejectError = null;
          break;
        } catch (error) {
          ejectError = error;
          if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
      if (ejectError) throw ejectError;
      void writeDiagnostic("installation.volume-ejected", { volumePath: candidate.volumePath });
    } catch (error) {
      void writeDiagnostic("installation.volume-eject-failed", {
        volumePath: candidate.volumePath,
        message: error.message,
      });
    }
  }
};

export const confirmMacInstallation = async ({
  app,
  dialog,
  getMainWindow,
  installationMarkerPath,
  writeDiagnostic,
}) => {
  if (!app.isPackaged || process.platform !== "darwin" || existsSync(installationMarkerPath())) return;

  const copy = desktopDialogCopy(app.getLocale());
  await dialog.showMessageBox(getMainWindow(), {
    type: "info",
    title: copy.installedTitle,
    message: copy.installedMessage,
    detail: copy.installedDetail,
    buttons: [copy.done],
  });
  await writeFile(installationMarkerPath(), new Date().toISOString(), { mode: 0o600 });
  await restrictFile(installationMarkerPath());
  void writeDiagnostic("installation.confirmed");
};
