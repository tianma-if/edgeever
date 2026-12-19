export type AssetSearchHitTargetType = "resource" | "folder";

export type AssetSearchHitAssetType =
  | "folder"
  | "image"
  | "pdf"
  | "text"
  | "audio"
  | "video"
  | "file";

/** One matched file or folder inside a searched folder subtree. */
export type AssetSearchHit = {
  id: string;
  targetType: AssetSearchHitTargetType;
  /** Null for folder hits; the file id otherwise. */
  resourceId: string | null;
  title: string;
  /** Folder that contains the hit. */
  folderId: string | null;
  /** Path below the searched root, ending with the hit name. */
  relativePath: string;
  /** Folders between the searched root and the hit, without the hit name. */
  folderPath: string;
  mimeType: string | null;
  byteSize: number | null;
  assetType: AssetSearchHitAssetType;
};

export type AssetSearchHitsResponse = {
  hits: AssetSearchHit[];
};
