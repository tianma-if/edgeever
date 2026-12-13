import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronRight, Folder, LoaderCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AttachmentFileIcon } from "@/components/attachments/AttachmentFileIcon";
import type { EdgeEverRepository } from "@/lib/repository";

export type BulkAssetSharePreviewTarget = {
  resourceId?: string;
  folderId?: string;
  name: string;
};

export type BulkAssetSharePreviewRepository = Pick<
  EdgeEverRepository,
  "listResourceFolderItems"
>;

const getTargetKey = (target: BulkAssetSharePreviewTarget) => (
  target.resourceId ? `resource:${target.resourceId}` : `folder:${target.folderId}`
);

const PreviewResource = ({
  name,
  filename,
  mimeType,
  depth,
}: {
  name: string;
  filename?: string | null;
  mimeType?: string | null;
  depth: number;
}) => (
  <div
    role="treeitem"
    aria-level={depth + 1}
    className="flex min-h-8 items-center gap-2 py-1.5 pr-3 text-xs text-slate-700"
    style={{ paddingLeft: `${8 + depth * 16}px` }}
  >
    <AttachmentFileIcon filename={filename ?? name} mimeType={mimeType} className="h-3.5 w-3.5" />
    <span className="min-w-0 flex-1 truncate">{name}</span>
  </div>
);

const PreviewFolder = ({
  repository,
  folderId,
  name,
  depth,
}: {
  repository: BulkAssetSharePreviewRepository;
  folderId: string;
  name: string;
  depth: number;
}) => {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const folderQuery = useInfiniteQuery({
    queryKey: ["bulk-asset-share-preview-folder", folderId],
    queryFn: async ({ pageParam, signal }) => {
      const page = await repository.listResourceFolderItems(folderId, {
        cursor: pageParam,
        limit: 200,
      });
      if (signal.aborted) {
        const error = new Error("Bulk asset share preview loading was aborted.");
        error.name = "AbortError";
        throw error;
      }
      return page;
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: expanded,
    retry: false,
  });
  const children = useMemo(() => {
    const folders: Array<{ key: string; id: string; name: string }> = [];
    const resources: Array<{ key: string; name: string; filename: string | null; mimeType: string | null }> = [];
    const seen = new Set<string>();
    for (const page of folderQuery.data?.pages ?? []) {
      for (const folder of page.folders) {
        const key = `folder:${folder.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        folders.push({ key, id: folder.id, name: folder.name });
      }
      for (const resource of page.resources) {
        const key = `resource:${resource.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        resources.push({
          key,
          name: resource.filename || resource.id,
          filename: resource.filename,
          mimeType: resource.mimeType,
        });
      }
    }
    return { folders, resources };
  }, [folderQuery.data]);

  return (
    <>
      <button
        type="button"
        role="treeitem"
        aria-level={depth + 1}
        aria-expanded={expanded}
        className="flex min-h-8 w-full items-center gap-2 py-1.5 pr-3 text-left text-xs text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400"
        style={{ paddingLeft: `${8 + depth * 16}px` }}
        onClick={() => setExpanded((current) => !current)}
      >
        <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${expanded ? "rotate-90" : ""}`} />
        <Folder className="h-3.5 w-3.5 shrink-0 text-amber-600" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
      </button>
      {expanded ? (
        <div role="group">
          {folderQuery.isPending ? (
            <div
              className="flex min-h-8 items-center gap-2 py-1.5 pr-3 text-xs text-slate-500"
              style={{ paddingLeft: `${40 + depth * 16}px` }}
              role="status"
            >
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              {t("assets.share.batchPreviewLoading")}
            </div>
          ) : folderQuery.isError && !folderQuery.data ? (
            <p
              className="py-1.5 pr-3 text-xs leading-5 text-rose-600"
              style={{ paddingLeft: `${40 + depth * 16}px` }}
              role="alert"
            >
              {t("assets.share.batchPreviewFailed")}
            </p>
          ) : (
            <>
              {children.folders.map((folder) => (
                <PreviewFolder
                  key={folder.key}
                  repository={repository}
                  folderId={folder.id}
                  name={folder.name}
                  depth={depth + 1}
                />
              ))}
              {children.resources.map((resource) => (
                <PreviewResource
                  key={resource.key}
                  name={resource.name}
                  filename={resource.filename}
                  mimeType={resource.mimeType}
                  depth={depth + 1}
                />
              ))}
              {!folderQuery.hasNextPage && children.folders.length === 0 && children.resources.length === 0 ? (
                <p
                  className="py-1.5 pr-3 text-xs text-slate-500"
                  style={{ paddingLeft: `${40 + depth * 16}px` }}
                >
                  {t("assets.empty")}
                </p>
              ) : null}
              {folderQuery.hasNextPage ? (
                <button
                  type="button"
                  className="flex min-h-8 w-full items-center gap-2 py-1.5 pr-3 text-left text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  style={{ paddingLeft: `${40 + depth * 16}px` }}
                  disabled={folderQuery.isFetchingNextPage}
                  onClick={() => void folderQuery.fetchNextPage()}
                >
                  {folderQuery.isFetchingNextPage ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
                  {t("sharing.loadMore")}
                </button>
              ) : null}
              {folderQuery.isError ? (
                <p
                  className="py-1.5 pr-3 text-xs leading-5 text-rose-600"
                  style={{ paddingLeft: `${40 + depth * 16}px` }}
                  role="alert"
                >
                  {t("assets.share.batchPreviewFailed")}
                </p>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </>
  );
};

export const BulkAssetSharePreview = ({
  repository,
  targets,
  showTitle = true,
}: {
  repository: BulkAssetSharePreviewRepository;
  targets: BulkAssetSharePreviewTarget[];
  showTitle?: boolean;
}) => {
  const { t } = useTranslation();

  return (
    <section className={showTitle ? "space-y-2" : undefined}>
      {showTitle ? (
        <p className="text-xs font-medium text-slate-700">{t("assets.share.batchPreviewTitle")}</p>
      ) : null}
      <div
        role="tree"
        aria-label={t("assets.share.batchPreviewTitle")}
        className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-card"
      >
        {targets.map((target) => target.folderId ? (
          <PreviewFolder
            key={getTargetKey(target)}
            repository={repository}
            folderId={target.folderId}
            name={target.name}
            depth={0}
          />
        ) : target.resourceId ? (
          <PreviewResource
            key={getTargetKey(target)}
            name={target.name}
            filename={target.name}
            depth={0}
          />
        ) : null)}
      </div>
    </section>
  );
};
