import type { TableHistory } from "./table-history";
import type { TableDocument, TableRecord } from "./table";

export const TABLE_HISTORY_MUTATION_LIMIT = 500;

export type TableRowMutation = {
  tableSchemaVersion?: number;
  expectedRevision: number;
  expectedContentHash: string;
  mutationId: string;
  editSessionId: string;
  history?: TableHistory;
  puts: TableRecord[];
  deletes: string[];
};

export type TableRowReceipt = {
  revision: number;
  contentHash: string;
  updatedAt: string;
  tableRevision: number;
};

export type TableSyncBase = {
  contentMarkdown: string;
  title: string;
  tags: string[];
};

export type TableRowChange =
  | { revision: number; id: string; deleted: true }
  | ({ revision: number; position: number; deleted: false } & TableRecord);

export type TableChangeCursor = { revision: number; recordId: string };
export type TableChangesPage = {
  revision: number;
  schemaRevision: number;
  recordCount: number;
  header: TableDocument;
  changes: TableRowChange[];
  next: TableChangeCursor | null;
};

export type TableHistoryCursor = { revision: number; kind: number; eventId: string };
export type TableHistoryPage = { history: TableHistory; next: TableHistoryCursor | null };
