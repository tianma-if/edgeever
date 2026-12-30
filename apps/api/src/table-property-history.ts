import { parseTableHistory, type TableDocument, type TableHistory } from "@edgeever/shared";
import { AppError } from "./app-error";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";
import { tableStatement } from "./table-query-sql";

export type PropertyHistoryCursor = { revision: number; kind: number; eventId: string };
export type PropertyHistoryPage = {
  history: TableHistory;
  next: PropertyHistoryCursor | null;
};

/** Indexed keyset pages read each event once across an operation. */
export class TablePropertyHistoryStore {
  private readonly sql: ReturnType<typeof tableStatement>;
  constructor(readonly db: DatabaseAdapter) { this.sql = tableStatement(db); }

  plan(workspace: string, table: string, revision: number, history: TableHistory): PreparedStatementAdapter[] {
    const validated = parseTableHistory(history);
    const statements: PreparedStatementAdapter[] = [];
    if (validated.events.length) {
      const rows = JSON.stringify(validated.events.map(event => ({
        id: event.id, recordId: event.recordId, fieldId: event.fieldId, payload: JSON.stringify(event),
      })));
      statements.push(
        this.sql`INSERT INTO ee_table_property_history(workspace_id,table_id,event_id,created_revision,record_id,field_id,event_json)
          SELECT ${workspace},${table},json_extract(value,'$.id'),${revision},json_extract(value,'$.recordId'),json_extract(value,'$.fieldId'),json_extract(value,'$.payload')
          FROM json_each(${rows}) WHERE true
          ON CONFLICT(workspace_id,table_id,event_id) DO NOTHING`,
        this.sql`INSERT INTO ee_table_assertion SELECT 0 WHERE EXISTS (
          SELECT 1 FROM json_each(${rows}) r LEFT JOIN ee_table_property_history h
          ON h.workspace_id=${workspace} AND h.table_id=${table} AND h.event_id=json_extract(r.value,'$.id')
          WHERE h.event_json IS NOT json_extract(r.value,'$.payload'))`,
      );
    }
    if (validated.deleted.length) {
      statements.push(
        this.sql`INSERT INTO ee_table_property_history_deletions(workspace_id,table_id,event_id,revision)
          SELECT ${workspace},${table},value,${revision} FROM json_each(${JSON.stringify(validated.deleted)}) WHERE true
          ON CONFLICT DO NOTHING`,
      );
    }
    return statements;
  }

  async page(workspace: string, table: string, through: number, since = 0, after?: PropertyHistoryCursor): Promise<PropertyHistoryPage> {
    if (!Number.isSafeInteger(through) || through < 1 || !Number.isSafeInteger(since) || since < 0 || since > through
      || after && (!Number.isSafeInteger(after.revision) || after.revision < since || after.revision > through
        || ![0, 1].includes(after.kind) || typeof after.eventId !== "string")) throw new AppError("bad_request", "Invalid property history cursor", 400);
    type EventRow = { revision: number; event_id: string; event_json: string | null };
    type Row = EventRow & { kind: number };
    const start = { revision: since + 1, eventId: "" };
    const cursor = after && after.revision > since ? after : start;
    let events: EventRow[] = [];
    if (after?.kind !== 1) {
      // Let SQLite merge both indexed ranges with the same collation as the page cursor.
      events = (await this.sql`SELECT created_revision AS revision,event_id,event_json
        FROM ee_table_property_history WHERE workspace_id=${workspace} AND table_id=${table}
        AND (created_revision,event_id)>(${cursor.revision},${cursor.eventId}) AND created_revision<=${through}
        UNION ALL
        SELECT r.revision AS revision,r.event_id,h.event_json
        FROM ee_table_property_history_restorations r
        JOIN ee_table_property_history h ON h.workspace_id=r.workspace_id AND h.table_id=r.table_id AND h.event_id=r.event_id
        WHERE r.workspace_id=${workspace} AND r.table_id=${table}
          AND (r.revision,r.event_id)>(${cursor.revision},${cursor.eventId}) AND r.revision<=${through}
          AND h.created_revision<=${since}
        ORDER BY revision,event_id LIMIT 51`.all<EventRow>()).results;
    }
    const results: Row[] = events.map(row => ({ ...row, kind: 0 }));
    if (results.length < 51) {
      const marker = after?.kind === 1 ? cursor : start;
      const deleted = await this.sql`SELECT revision,1 AS kind,event_id,NULL AS event_json
        FROM ee_table_property_history_deletions WHERE workspace_id=${workspace} AND table_id=${table}
        AND (revision,event_id)>(${marker.revision},${marker.eventId}) AND revision<=${through}
        ORDER BY revision,event_id LIMIT ${51 - results.length}`.all<Row>();
      results.push(...deleted.results);
    }
    const visible = results.slice(0, 50);
    const last = visible.at(-1);
    return { history: parseTableHistory({
      events: visible.filter(row => row.kind === 0).map(row => JSON.parse(row.event_json!)),
      deleted: visible.filter(row => row.kind === 1).map(row => row.event_id),
    }), next: results.length > 50 && last ? { revision: last.revision, kind: last.kind, eventId: last.event_id } : null };
  }

  async read(workspace: string, table: string, through: number, since = 0): Promise<TableHistory> {
    const history: TableHistory = { events: [], deleted: [] };
    let after: PropertyHistoryCursor | undefined;
    do {
      const page = await this.page(workspace, table, through, since, after);
      history.events.push(...page.history.events);
      history.deleted.push(...page.history.deleted);
      after = page.next ?? undefined;
    } while (after);
    return parseTableHistory(history);
  }

  async record(workspace: string, table: string, through: number, recordId: string, since = 0): Promise<TableHistory> {
    const { results } = await this.sql`SELECT h.event_json FROM ee_table_property_history h
      WHERE h.workspace_id=${workspace} AND h.table_id=${table} AND h.record_id=${recordId} AND h.created_revision<=${through}
        AND (h.created_revision>${since} OR EXISTS (
          SELECT 1 FROM ee_table_property_history_restorations r WHERE r.workspace_id=h.workspace_id
            AND r.table_id=h.table_id AND r.event_id=h.event_id AND r.revision<=${through} AND r.revision>${since}))
      AND NOT EXISTS (SELECT 1 FROM ee_table_property_history_deletions d WHERE d.workspace_id=h.workspace_id
        AND d.table_id=h.table_id AND d.event_id=h.event_id AND d.revision<=${through} AND d.revision>${since})`.all<{ event_json: string }>();
    return parseTableHistory({ events: results.map(row => JSON.parse(row.event_json)), deleted: [] });
  }

  async records(workspace: string, table: string, through: number, recordIds: string[], since = 0): Promise<TableHistory> {
    if (!recordIds.length) return { events: [], deleted: [] };
    const { results } = await this.sql`SELECT h.event_json FROM ee_table_property_history h
      WHERE h.workspace_id=${workspace} AND h.table_id=${table} AND h.record_id IN (SELECT value FROM json_each(${JSON.stringify(recordIds)}))
        AND h.created_revision<=${through}
        AND (h.created_revision>${since} OR EXISTS (
          SELECT 1 FROM ee_table_property_history_restorations r WHERE r.workspace_id=h.workspace_id
            AND r.table_id=h.table_id AND r.event_id=h.event_id AND r.revision<=${through} AND r.revision>${since}))
      AND NOT EXISTS (SELECT 1 FROM ee_table_property_history_deletions d WHERE d.workspace_id=h.workspace_id
        AND d.table_id=h.table_id AND d.event_id=h.event_id AND d.revision<=${through} AND d.revision>${since})`.all<{ event_json: string }>();
    return parseTableHistory({ events: results.map(row => JSON.parse(row.event_json)), deleted: [] });
  }

  async hydrate(workspace: string, table: string, document: TableDocument): Promise<TableDocument> {
    if (document.historyRef === undefined) return document;
    return { ...document, history: await this.read(workspace, table, document.historyRef, document.historySince ?? 0) };
  }
}
