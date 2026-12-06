export type ContainerImageSource =
  | "official-ghcr"
  | "custom"
  | "unknown";

const OFFICIAL_GHCR_IMAGE = "ghcr.io/tianma-if/edgeever";

const matchesImageRepository = (reference: string, repository: string) =>
  reference === repository
  || reference.startsWith(`${repository}:`)
  || reference.startsWith(`${repository}@`);

export const resolveContainerImageSource = (
  imageReference: string | null | undefined,
): ContainerImageSource => {
  const normalized = imageReference?.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "") ?? "";
  if (!normalized) return "unknown";
  if (matchesImageRepository(normalized, OFFICIAL_GHCR_IMAGE)) return "official-ghcr";
  return "custom";
};
