import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const sectionSource = readFileSync(new URL("./ShareManagementSection.tsx", import.meta.url), "utf8");
const cardSource = readFileSync(new URL("./ShareManagementCard.tsx", import.meta.url), "utf8");
const previewSource = readFileSync(new URL("./ShareManagementPreviewDialog.tsx", import.meta.url), "utf8");
const hookSource = readFileSync(new URL("../../hooks/useRecordPublicShareView.ts", import.meta.url), "utf8");
const publicNoteSource = readFileSync(new URL("../PublicSharePage.tsx", import.meta.url), "utf8");
const publicNotebookSource = readFileSync(new URL("../PublicNotebookSharePage.tsx", import.meta.url), "utf8");
const publicAssetSource = readFileSync(new URL("../PublicAssetSharePage.tsx", import.meta.url), "utf8");

describe("share management pagination and view reporting", () => {
  test("loads each section page from the server with filters and sorting", () => {
    expect(sectionSource).toContain("useInfiniteQuery");
    expect(sectionSource).toContain("api.getShareManagementSection(direction, kind");
    expect(sectionSource).toContain("getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined");
    expect(sectionSource).toContain("setDebouncedSearch");
    expect(sectionSource).not.toContain("const filtered = useMemo");
    expect(sectionSource).toContain("sortBy,");
    expect(sectionSource).toContain("sortDir,");
    expect(sectionSource).toContain("sharedFrom: sharedFrom || undefined");
    expect(sectionSource).toContain("sharedTo: sharedTo || undefined");
  });

  test("makes sortable column headers and exposes load more with retry states", () => {
    expect(sectionSource).toContain("const SortableHeader = (");
    expect(sectionSource).toContain('column="title"');
    expect(sectionSource).toContain('column="viewCount"');
    expect(sectionSource).toContain('column="createdAt"');
    expect(sectionSource).toContain("query.fetchNextPage()");
    expect(sectionSource).toContain('query.isFetchNextPageError ? <span className="esm-footer-error">加载更多失败</span>');
    expect(sectionSource).toContain("query.refetch()");
    expect(cardSource).toContain("api.getShareManagementCounts()");
    expect(cardSource).not.toContain("api.getShareManagement()");
  });

  test("records received views only after content is shown", () => {
    expect(previewSource).toContain("api.recordSharedWithMeView");
    expect(previewSource).toContain("incomingViewReady");
    expect(previewSource).toContain("incomingViewKey");
    expect(previewSource).toContain("reportedViewRef.current === incomingViewKey");
  });

  test("reports public note, notebook, and attachment views after content loads", () => {
    expect(hookSource).toContain("api.recordPublicShareView");
    expect(hookSource).toContain("reportedRef.current === key");
    expect(publicNoteSource).toContain('useRecordPublicShareView("note", token, Boolean(share))');
    expect(publicNotebookSource).toContain('useRecordPublicShareView("notebook", token, Boolean(share))');
    expect(publicAssetSource).toContain('useRecordPublicShareView("asset", code, Boolean(share))');
  });
});
