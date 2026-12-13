import {
  AssetShareDialog,
  type AssetShareRepository,
  type AssetShareTarget,
} from "./AssetShareDialog";

export type BulkAssetShareTarget = AssetShareTarget & {
  key: string;
};

export const BulkAssetShareDialog = ({
  repository,
  targets,
  onOpenChange,
}: {
  repository: AssetShareRepository;
  targets: BulkAssetShareTarget[];
  onOpenChange: (open: boolean) => void;
}) => (
  <AssetShareDialog
    repository={repository}
    targets={targets.map(({ key: _key, ...target }) => target)}
    open
    onOpenChange={onOpenChange}
  />
);
