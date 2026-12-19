import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, File, Folder, LoaderCircle, LockKeyhole } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router";
import { api, ApiRequestError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format-bytes";
import { isPdfAttachment } from "@edgeever/shared";
import { AttachmentFileIcon } from "@/components/attachments/AttachmentFileIcon";
import { useRecordPublicShareView } from "@/hooks/useRecordPublicShareView";
import { PublicSharePasswordForm } from "./PublicSharePage";

const isPasswordRequired = (error: unknown) =>
  error instanceof ApiRequestError && error.code === "share_password_required";

export const PublicAssetSharePage = () => {
  const { t } = useTranslation();
  const { code = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const shareQuery = useInfiniteQuery({
    queryKey: ["public-asset-share", code],
    queryFn: ({ pageParam }) => api.getPublicAssetShare(code, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.share.nextCursor,
    enabled: Boolean(code),
    retry: false,
  });
  const share = shareQuery.data?.pages[0]?.share;
  useRecordPublicShareView("asset", code, Boolean(share?.share?.trackViews));

  useEffect(() => {
    if (share?.folder) setCurrentFolderId(share.folder.id);
  }, [share?.folder?.id]);

  useEffect(() => {
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex,nofollow,noarchive";
    document.head.appendChild(robots);
    document.title = share
      ? `${share.target.name} · EdgeEver`
      : t("assets.public.title");
    return () => {
      robots.remove();
    };
  }, [share, t]);

  const allFolders = share?.folders ?? [];
  const rootFolder = share?.folder ?? null;
  const activeFolderId = currentFolderId ?? rootFolder?.id ?? null;
  const breadcrumb = useMemo(() => {
    if (!rootFolder || !activeFolderId) return [];
    const byId = new Map(allFolders.map((folder) => [folder.id, folder]));
    byId.set(rootFolder.id, rootFolder);
    const path = [] as Array<{ id: string; name: string }>;
    let cursor = byId.get(activeFolderId);
    while (cursor) {
      path.unshift({ id: cursor.id, name: cursor.name });
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    return path;
  }, [activeFolderId, allFolders, rootFolder]);
  const folders = useMemo(
    () => allFolders.filter((folder) => folder.parentId === activeFolderId),
    [activeFolderId, allFolders],
  );
  const resources = useMemo(
    () => (shareQuery.data?.pages.flatMap((page) => page.share.resources) ?? [])
      .filter((resource) => rootFolder ? resource.folderId === activeFolderId : true),
    [activeFolderId, rootFolder, shareQuery.data?.pages],
  );
  const shareBasePath = `/share/asset/${encodeURIComponent(code)}`;
  const rawResourceUrl = (resource: { publicCode: string }) => rootFolder
    ? `${shareBasePath}/raw/${encodeURIComponent(resource.publicCode)}`
    : `${shareBasePath}/raw`;
  const downloadResourceUrl = (resource: { publicCode: string }) =>
    `${shareBasePath}/files/${encodeURIComponent(resource.publicCode)}`;
  const resumeAfterUnlock = async () => {
    const next = new URLSearchParams(location.search).get("next");
    if (next) {
      try {
        const target = new URL(next, window.location.origin);
        const allowedPrefix = `${shareBasePath}/`;
        if (target.origin === window.location.origin && target.pathname.startsWith(allowedPrefix)) {
          navigate(`${target.pathname}${target.search}${target.hash}`, { replace: true });
          return;
        }
      } catch {
        // Fall through and refresh the share page when `next` is malformed.
      }
    }
    await shareQuery.refetch();
  };

  if (shareQuery.isLoading) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-slate-50 text-slate-500" role="status">
        <LoaderCircle className="h-6 w-6 animate-spin" />
      </main>
    );
  }

  if (isPasswordRequired(shareQuery.error)) {
    return (
      <PublicSharePasswordForm
        token={code}
        unlock={(password) => api.unlockPublicAssetShare(code, password)}
        onUnlocked={resumeAfterUnlock}
      />
    );
  }

  if (shareQuery.isError || !share) {
    const expired = shareQuery.error instanceof ApiRequestError && shareQuery.error.code === "share_expired";
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-5">
        <section className="w-full max-w-lg rounded-lg border border-slate-200 bg-card p-8 text-center shadow-sm">
          <LockKeyhole className="mx-auto h-9 w-9 text-slate-500" />
          <h1 className="mt-4 text-xl font-semibold text-slate-900">{t(expired ? "sharing.publicExpired" : "assets.public.unavailableTitle")}</h1>
          <p className="mt-2 text-sm text-slate-500">{t(expired ? "sharing.publicExpiredHint" : "assets.public.unavailableDescription")}</p>
        </section>
      </main>
    );
  }

  const downloadResource = (resource: { publicCode: string; filename?: string | null; id: string }) => {
    const anchor = document.createElement("a");
    anchor.href = downloadResourceUrl(resource);
    anchor.download = resource.filename || resource.id;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  return (
    <main className="min-h-[100dvh] bg-slate-50">
      <header className="border-b border-slate-200 bg-card">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-5 py-5 sm:px-8">
          <p className="text-xs font-medium text-slate-500">{t("assets.public.sharedLibrary")}</p>
          <div className="flex items-start gap-3">
            {rootFolder ? <Folder className="mt-0.5 h-6 w-6 shrink-0 text-slate-700" /> : <File className="mt-0.5 h-6 w-6 shrink-0 text-slate-700" />}
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold text-slate-950">{share.target.name}</h1>
              <p className="mt-1 text-xs text-slate-500">
                {share.target.path.map((segment) => segment.name).join(" / ")}
              </p>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-5 py-6 sm:px-8">
        {rootFolder ? (
          <nav className="mb-4 flex flex-wrap items-center gap-1 text-xs text-slate-500" aria-label={t("assets.public.breadcrumb")}>
            {breadcrumb.map((item, index) => (
              <span key={item.id} className="flex items-center gap-1">
                {index > 0 ? <span aria-hidden="true">/</span> : null}
                <button
                  type="button"
                  className={`rounded px-1.5 py-1 hover:bg-slate-200/70 ${item.id === activeFolderId ? "font-semibold text-slate-900" : ""}`}
                  onClick={() => setCurrentFolderId(item.id)}
                >
                  {item.name}
                </button>
              </span>
            ))}
          </nav>
        ) : null}

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-card shadow-sm">
          {folders.length === 0 && resources.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-5 py-20 text-center text-slate-500">
              <Folder className="h-9 w-9 text-slate-300" />
              <p className="mt-3 text-sm font-medium">{t("assets.public.empty")}</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {folders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400"
                  onClick={() => setCurrentFolderId(folder.id)}
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-md bg-amber-50 text-amber-700">
                    <Folder className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">{folder.name}</span>
                  <ArrowLeft className="h-4 w-4 rotate-180 text-slate-400" />
                </button>
              ))}
              {resources.map((resource) => {
                const rawUrl = rawResourceUrl(resource);
                return (
                  <div key={resource.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-100 bg-slate-50">
                      {resource.kind === "image" && !isPdfAttachment(resource.mimeType, resource.filename) ? (
                        <img src={rawUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <AttachmentFileIcon mimeType={resource.mimeType} filename={resource.filename} className="h-5 w-5 text-slate-600" />
                      )}
                    </span>
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => downloadResource(resource)}>
                      <span className="block truncate text-sm font-medium text-slate-900">{resource.filename || resource.id}</span>
                      <span className="mt-0.5 block truncate text-xs text-slate-500">
                        {formatBytes(resource.byteSize)} · {resource.mimeType || t("assets.public.file")}
                      </span>
                    </button>
                    <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label={t("assets.public.download", { filename: resource.filename || resource.id })} onClick={() => downloadResource(resource)}>
                      <Download className="h-4 w-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {shareQuery.hasNextPage ? (
          <div className="mt-5 flex justify-center">
            <Button size="sm" variant="outline" disabled={shareQuery.isFetchingNextPage} onClick={() => void shareQuery.fetchNextPage()}>
              {shareQuery.isFetchingNextPage ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
              {t("assets.loadMore")}
            </Button>
          </div>
        ) : null}
      </div>
    </main>
  );
};
