/** Kept free of imports so Node-loaded entry points can share the public asset path contract. */

const PUBLIC_ASSET_SHARE_API_PATH_PATTERN =
  /^\/share\/asset\/[a-z0-9]{3,32}\/(?:data|unlock|views|raw|raw\/[a-z0-9]{8,32}|files\/[a-z0-9]{8,32})\/?$/;

export const isPublicAssetShareApiPath = (pathname: string) =>
  PUBLIC_ASSET_SHARE_API_PATH_PATTERN.test(pathname);
