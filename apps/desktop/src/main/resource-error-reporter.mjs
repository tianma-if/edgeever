// Throttles repeated diagnostics for the same resource failure so an
// offline / weak-network note with many uncached resources does not flood the
// log with one `resource.cache-failed` entry per retry. A successful serve
// clears the entry, so the next failure is reported again.
export const createResourceErrorReporter = (
  report,
  { windowMs = 30_000, now = Date.now } = {},
) => {
  const lastReportedAt = new Map();
  const keyFor = (resourceId, error) => `${resourceId}\0${error?.message ?? String(error)}`;
  const reporter = (resourceId, error) => {
    const key = keyFor(resourceId, error);
    const at = now();
    const previous = lastReportedAt.get(key);
    if (previous !== undefined && at - previous < windowMs) return;
    lastReportedAt.set(key, at);
    report(resourceId, error);
  };
  reporter.success = (resourceId) => {
    for (const key of lastReportedAt.keys()) {
      if (key.startsWith(`${resourceId}\0`)) lastReportedAt.delete(key);
    }
  };
  return reporter;
};
