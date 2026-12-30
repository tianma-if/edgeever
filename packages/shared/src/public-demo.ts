/** Placeholder for self-hosted instance URL inputs. Avoid fake example.com hosts. */
export const SELF_HOSTED_INSTANCE_URL_PLACEHOLDER = "https://notes.yourdomain.com";

/** Trim user input for an instance URL without rewriting hosts. */
export const resolveInstanceUrlInput = (value: string) => value.trim();

/** Trim whitespace, default missing schemes to https://, and drop trailing slashes. */
export const normalizeInstanceUrl = (value: string) => {
  const resolved = resolveInstanceUrlInput(value);
  if (!resolved) {
    return resolved;
  }
  const withProtocol = /:\/\//.test(resolved) ? resolved : `https://${resolved}`;
  return withProtocol.replace(/\/+$/, "");
};
