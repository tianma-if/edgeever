export const AUTO_UPDATE_PREFERENCE_DEFAULT = Object.freeze({ autoUpdateEnabled: false });

export const normalizeAutoUpdatePreference = (value) => ({
  autoUpdateEnabled: Boolean(value && typeof value === "object" && value.autoUpdateEnabled === true),
});

export const normalizeAutoUpdatePatch = (patch) => {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
  if (!Object.hasOwn(patch, "autoUpdateEnabled") || typeof patch.autoUpdateEnabled !== "boolean") return null;
  return { autoUpdateEnabled: patch.autoUpdateEnabled };
};

export const createAutoUpdatePreferenceController = ({
  preferencePath,
  readFile,
  writeFile,
  rename,
  unlink,
  supported = true,
  onChange = () => {},
}) => {
  let saved = { ...AUTO_UPDATE_PREFERENCE_DEFAULT };
  let chain = Promise.resolve();

  const enqueue = (task) => {
    const run = chain.then(task, task);
    chain = run.then(() => {}, () => {});
    return run;
  };

  const state = (error) => ({
    supported: supported === true,
    autoUpdateEnabled: saved.autoUpdateEnabled === true,
    ...(error ? { error } : {}),
  });

  const persist = async (preference) => {
    const temporaryPath = `${preferencePath}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(preference), { mode: 0o600 });
    try {
      await rename(temporaryPath, preferencePath);
    } catch (error) {
      await unlink(temporaryPath).catch(() => {});
      throw error;
    }
    saved = preference;
  };

  const load = () => enqueue(async () => {
    try {
      const raw = await readFile(preferencePath, "utf8");
      saved = normalizeAutoUpdatePreference(JSON.parse(raw));
    } catch (error) {
      if (error?.code === "ENOENT") {
        saved = { ...AUTO_UPDATE_PREFERENCE_DEFAULT };
      } else {
        throw error;
      }
    }
    onChange(saved.autoUpdateEnabled);
    return state();
  });

  const update = (patch) => enqueue(async () => {
    const normalized = normalizeAutoUpdatePatch(patch);
    if (!normalized) return state("invalid");
    try {
      await persist(normalized);
    } catch {
      return state("saveFailed");
    }
    onChange(saved.autoUpdateEnabled);
    return state();
  });

  return {
    load,
    current: () => state(),
    update,
  };
};
