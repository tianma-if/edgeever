import { useTranslation } from "react-i18next";
import {
  BulkAssetSharePreview,
  type BulkAssetSharePreviewRepository,
} from "./BulkAssetSharePreview";
import { InternalShareTargetsPanel } from "./InternalShareSection";

export type BulkInternalShareTarget = {
  key: string;
  kind: "resource" | "folder";
  targetId: string;
  name: string;
};

export const BulkInternalShareSection = ({
  repository,
  targets,
  enabled,
}: {
  repository: BulkAssetSharePreviewRepository;
  targets: BulkInternalShareTarget[];
  enabled: boolean;
}) => {
  const { t } = useTranslation();

  return (
    <InternalShareTargetsPanel
      targets={targets}
      enabled={enabled}
      hint={t("sharing.internalBatchHint")}
      preview={(
        <BulkAssetSharePreview
          repository={repository}
          targets={targets.map((target) => target.kind === "resource"
            ? { resourceId: target.targetId, name: target.name }
            : { folderId: target.targetId, name: target.name })}
          showTitle={false}
        />
      )}
    />
  );
};
