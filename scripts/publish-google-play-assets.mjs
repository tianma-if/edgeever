import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleAuth } from "google-auth-library";
import sharp from "sharp";

const ANDROID_PUBLISHER_SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const API_ORIGIN = "https://androidpublisher.googleapis.com";
const DEFAULT_PACKAGE_NAME = "org.edgeever.mobile";
const REQUEST_TIMEOUT_MS = 60_000;
const TABLET_SCREENSHOT_TYPES = ["sevenInchScreenshots", "tenInchScreenshots"];

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const defaultStoreAssetsDir = path.join(projectRoot, "apps/mobile/store-assets");

export const parsePlayAssetArgs = (argv) => {
  const options = {
    assetsDir: defaultStoreAssetsDir,
    dryRun: false,
    inspectOnly: false,
    packageName: process.env.ANDROID_PACKAGE_NAME || DEFAULT_PACKAGE_NAME,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--inspect") {
      options.inspectOnly = true;
      options.dryRun = true;
    } else if (arg === "--assets-dir") {
      const value = argv[index + 1]?.trim();
      if (!value) throw new Error("--assets-dir requires a path.");
      options.assetsDir = path.resolve(value);
      index += 1;
    } else if (arg === "--package-name") {
      const value = argv[index + 1]?.trim();
      if (!value) throw new Error("--package-name requires a value.");
      options.packageName = value;
      index += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
};

const naturalSort = (left, right) =>
  left.localeCompare(right, "en-US", { numeric: true, sensitivity: "base" });

const listMatchingFiles = async (dirPath, pattern) => {
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && pattern.test(entry.name))
      .map((entry) => path.join(dirPath, entry.name))
      .sort((a, b) => naturalSort(path.basename(a), path.basename(b)));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
};

export const validatePlayGraphicBuffer = async (buffer, filePath, imageType) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error(`Empty store graphic: ${filePath}`);
  }
  if (buffer.length > 8 * 1024 * 1024) {
    throw new Error(`Store graphic exceeds 8 MB limit: ${filePath}`);
  }
  const metadata = await sharp(buffer).metadata();
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  const format = metadata.format;
  if (format !== "png" && format !== "jpeg") {
    throw new Error(`Unsupported format ${String(format)} for ${filePath}; expected PNG or JPEG.`);
  }
  if (metadata.hasAlpha) {
    throw new Error(`Google Play graphic must not contain an alpha channel: ${filePath}`);
  }
  if (imageType === "icon") {
    if (width !== 512 || height !== 512 || format !== "png") {
      throw new Error(`Google Play icon must be 512x512 PNG: ${filePath} (${width}x${height} ${format})`);
    }
  } else if (imageType === "featureGraphic") {
    if (width !== 1024 || height !== 500) {
      throw new Error(`Google Play featureGraphic must be 1024x500: ${filePath} (${width}x${height})`);
    }
  } else {
    const minSide = Math.min(width, height);
    const maxSide = Math.max(width, height);
    if (minSide < 320 || maxSide > 3840) {
      throw new Error(`Screenshot dimensions out of 320..3840 range: ${filePath} (${width}x${height})`);
    }
    if (maxSide > minSide * 2) {
      throw new Error(`Screenshot exceeds 2:1 max aspect ratio: ${filePath} (${width}x${height})`);
    }
  }
  return {
    contentType: format === "png" ? "image/png" : "image/jpeg",
    filePath,
    height,
    sizeBytes: buffer.length,
    width,
  };
};

const parseHeadingSection = (markdown, heading) => {
  const match = markdown.match(
    new RegExp(`^## ${heading}\\n\\n([\\s\\S]*?)(?:\\n\\n## |$)`, "m"),
  );
  if (!match) {
    throw new Error(`Missing "## ${heading}" in Google Play metadata markdown.`);
  }
  return match[1].trim();
};

export const loadLocalPlayListingsCopy = async (assetsDir = defaultStoreAssetsDir) => {
  const specs = [
    ["en-US", "play/metadata.en-US.md", ["Title", "Short description", "Full description"]],
    ["zh-CN", "play/metadata.zh-CN.md", ["标题", "简短说明", "完整说明"]],
    ["ja-JP", "play/metadata.ja-JP.md", ["Title", "Short description", "Full description"]],
    ["pl-PL", "play/metadata.pl-PL.md", ["Title", "Short description", "Full description"]],
  ];
  const entries = new Map();
  for (const [language, relPath, [titleH, shortH, fullH]] of specs) {
    try {
      const text = await readFile(path.join(assetsDir, relPath), "utf8");
      entries.set(language, {
        fullDescription: parseHeadingSection(text, fullH),
        language,
        shortDescription: parseHeadingSection(text, shortH),
        title: parseHeadingSection(text, titleH),
      });
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) {
        throw error;
      }
    }
  }
  return entries;
};

export const loadLocalPlayAssets = async (assetsDir = defaultStoreAssetsDir) => {
  const iconPath = path.join(assetsDir, "play-icon-512.png");
  const featureGraphicPath = path.join(assetsDir, "feature-graphic.png");
  const zhScreenshots = await listMatchingFiles(assetsDir, /^phone-\d+.*-1080x1920\.(?:jpe?g|png)$/i);
  const enScreenshots = await listMatchingFiles(
    path.join(assetsDir, "play/en-US"),
    /^phone-\d+.*-1080x1920\.(?:jpe?g|png)$/i,
  );

  if (zhScreenshots.length < 2 || zhScreenshots.length > 8) {
    throw new Error(
      `Expected 2..8 Play screenshots in ${assetsDir}, found ${zhScreenshots.length}.`,
    );
  }
  if (enScreenshots.length !== 0 && (enScreenshots.length < 2 || enScreenshots.length > 8)) {
    throw new Error(
      `Expected 0 or 2..8 English Play screenshots in ${path.join(assetsDir, "play/en-US")}, found ${enScreenshots.length}.`,
    );
  }

  const readValidated = async (filePath, imageType) => {
    const buffer = await readFile(filePath);
    const info = await validatePlayGraphicBuffer(buffer, filePath, imageType);
    return { ...info, buffer };
  };

  const icon = await readValidated(iconPath, "icon");
  const featureGraphic = await readValidated(featureGraphicPath, "featureGraphic");
  const zhValidated = await Promise.all(
    zhScreenshots.map((filePath) => readValidated(filePath, "phoneScreenshots")),
  );
  const enValidated =
    enScreenshots.length >= 2
      ? await Promise.all(
          enScreenshots.map((filePath) => readValidated(filePath, "phoneScreenshots")),
        )
      : zhValidated;

  const listingsCopy = await loadLocalPlayListingsCopy(assetsDir);

  return {
    featureGraphic,
    icon,
    listingsCopy,
    screenshotsForLanguage(language) {
      return String(language).toLowerCase().startsWith("zh") ? zhValidated : enValidated;
    },
  };
};

const getServiceAccountCredentials = () => {
  const encoded = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64?.trim();
  if (!encoded) {
    throw new Error("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64 is required.");
  }
  try {
    return JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
  } catch {
    throw new Error("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64 is not valid base64-encoded JSON.");
  }
};

export const mergeAuthHeaders = (authHeaders, extraHeaders = {}) => {
  const merged = new Headers(authHeaders);
  const extra = new Headers(extraHeaders);
  extra.forEach((value, key) => {
    merged.set(key, value);
  });
  return merged;
};

const createAuthorizedFetch = async (fetchImpl = fetch) => {
  const auth = new GoogleAuth({
    credentials: getServiceAccountCredentials(),
    scopes: [ANDROID_PUBLISHER_SCOPE],
  });
  const client = await auth.getClient();
  return async (url, init = {}) => {
    const authHeaders = await client.getRequestHeaders();
    const response = await fetchImpl(url, {
      ...init,
      headers: mergeAuthHeaders(authHeaders, init.headers),
      signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return response;
  };
};

const callJson = async (authorizedFetch, method, endpointPath, body) => {
  const response = await authorizedFetch(`${API_ORIGIN}${endpointPath}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    method,
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Google Play API ${method} ${endpointPath} failed (${response.status}): ${text}`);
  }
  return text ? JSON.parse(text) : {};
};

const uploadMedia = async (authorizedFetch, endpointPath, asset) => {
  const response = await authorizedFetch(`${API_ORIGIN}${endpointPath}?uploadType=media`, {
    body: asset.buffer,
    headers: {
      "Content-Length": String(asset.buffer.length),
      "Content-Type": asset.contentType,
    },
    method: "POST",
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      `Google Play media upload ${endpointPath} (${path.basename(asset.filePath)}) failed (${response.status}): ${text}`,
    );
  }
  return text ? JSON.parse(text) : {};
};

export const syncGooglePlayStoreAssets = async ({
  assets,
  authorizedFetch,
  dryRun = false,
  inspectOnly = false,
  packageName = DEFAULT_PACKAGE_NAME,
}) => {
  const encodedPkg = encodeURIComponent(packageName);
  const editsBase = `/androidpublisher/v3/applications/${encodedPkg}/edits`;
  const edit = await callJson(authorizedFetch, "POST", editsBase, {});
  const editId = edit.id;
  if (!editId) {
    throw new Error("Google Play API did not return an edit ID.");
  }

  const cleanupDraftEdit = async () => {
    try {
      await callJson(authorizedFetch, "DELETE", `${editsBase}/${encodeURIComponent(editId)}`);
    } catch {
      // Best-effort cleanup of uncommitted edit.
    }
  };

  try {
    const listingsPayload = await callJson(
      authorizedFetch,
      "GET",
      `${editsBase}/${encodeURIComponent(editId)}/listings`,
    );
    const existingLanguageSet = new Set(
      (listingsPayload.listings ?? []).map((entry) => entry.language).filter(Boolean),
    );
    const copyMap = assets.listingsCopy instanceof Map ? assets.listingsCopy : new Map();
    const allLanguageSet = new Set([...existingLanguageSet, ...copyMap.keys()]);
    const languages = [...allLanguageSet].sort(naturalSort);

    if (languages.length === 0) {
      throw new Error(`Google Play returned no active store listings for ${packageName}.`);
    }

    const localeSummaries = [];
    for (const language of languages) {
      const encodedLang = encodeURIComponent(language);
      const imagesBase = `${editsBase}/${encodeURIComponent(editId)}/listings/${encodedLang}`;
      const uploadBase = `/upload${imagesBase}`;
      const screenshots = assets.screenshotsForLanguage(language);
      const listingCopy = copyMap.get(language);
      const createdListing = !existingLanguageSet.has(language) && Boolean(listingCopy);

      const existingCounts = {};
      if (existingLanguageSet.has(language)) {
        for (const imageType of ["icon", "featureGraphic", "phoneScreenshots", ...TABLET_SCREENSHOT_TYPES]) {
          const current = await callJson(authorizedFetch, "GET", `${imagesBase}/${imageType}`);
          existingCounts[imageType] = (current.images ?? []).length;
        }
      } else {
        for (const imageType of ["icon", "featureGraphic", "phoneScreenshots", ...TABLET_SCREENSHOT_TYPES]) {
          existingCounts[imageType] = 0;
        }
      }

      const tabletSlotsToUpdate = TABLET_SCREENSHOT_TYPES.filter(
        (imageType) => existingCounts[imageType] > 0,
      );

      if (!inspectOnly && !dryRun) {
        if (listingCopy) {
          await callJson(authorizedFetch, "PUT", imagesBase, {
            fullDescription: listingCopy.fullDescription,
            language,
            shortDescription: listingCopy.shortDescription,
            title: listingCopy.title,
          });
        }
        await callJson(authorizedFetch, "DELETE", `${imagesBase}/icon`);
        await uploadMedia(authorizedFetch, `${uploadBase}/icon`, assets.icon);

        await callJson(authorizedFetch, "DELETE", `${imagesBase}/featureGraphic`);
        await uploadMedia(authorizedFetch, `${uploadBase}/featureGraphic`, assets.featureGraphic);

        for (const slot of ["phoneScreenshots", ...tabletSlotsToUpdate]) {
          await callJson(authorizedFetch, "DELETE", `${imagesBase}/${slot}`);
          for (const shot of screenshots) {
            await uploadMedia(authorizedFetch, `${uploadBase}/${slot}`, shot);
          }
        }
      }

      localeSummaries.push({
        createdListing,
        existingCounts,
        language,
        screenshotFiles: screenshots.map((shot) => path.basename(shot.filePath)),
        syncedListingCopy: Boolean(listingCopy),
        updatedSlots: ["icon", "featureGraphic", "phoneScreenshots", ...tabletSlotsToUpdate],
      });
    }

    if (inspectOnly || dryRun) {
      await cleanupDraftEdit();
      return {
        committed: false,
        editId,
        locales: localeSummaries,
        packageName,
      };
    }

    await callJson(authorizedFetch, "POST", `${editsBase}/${encodeURIComponent(editId)}:validate`);
    await callJson(authorizedFetch, "POST", `${editsBase}/${encodeURIComponent(editId)}:commit`);

    return {
      committed: true,
      editId,
      locales: localeSummaries,
      packageName,
    };
  } catch (error) {
    await cleanupDraftEdit();
    throw error;
  }
};

const run = async () => {
  const options = parsePlayAssetArgs(process.argv.slice(2));
  const assets = await loadLocalPlayAssets(options.assetsDir);
  if (options.dryRun && !process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64?.trim()) {
    console.log(
      JSON.stringify(
        {
          dryRunLocalOnly: true,
          enScreenshots: assets.screenshotsForLanguage("en-US").map((s) => path.basename(s.filePath)),
          featureGraphic: `${assets.featureGraphic.width}x${assets.featureGraphic.height}`,
          icon: `${assets.icon.width}x${assets.icon.height}`,
          packageName: options.packageName,
          zhScreenshots: assets.screenshotsForLanguage("zh-CN").map((s) => path.basename(s.filePath)),
        },
        null,
        2,
      ),
    );
    return;
  }
  const authorizedFetch = await createAuthorizedFetch();
  const summary = await syncGooglePlayStoreAssets({
    assets,
    authorizedFetch,
    dryRun: options.dryRun,
    inspectOnly: options.inspectOnly,
    packageName: options.packageName,
  });
  console.log(JSON.stringify(summary, null, 2));
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(
      `[publish-google-play-assets] failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  });
}
