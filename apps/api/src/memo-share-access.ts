import { isoNow } from "./entity-utils";
import type { DatabaseAdapter } from "./storage-contract";

/** Expiry is decided on the server only; stored values are normalized UTC ISO strings. */
export const isMemoShareExpired = (expiresAt: string | null | undefined, now = isoNow()) =>
  Boolean(expiresAt) && (expiresAt as string) <= now;

export type ShareViewCountResult = {
  viewCount: number;
  lastViewedAt: string;
};

/** Atomically records one successful content view and returns the stored counter. */
export const incrementMemoShareView = async (
  db: DatabaseAdapter,
  token: string,
): Promise<ShareViewCountResult | null> => {
  const now = isoNow();
  const row = await db.prepare(
    `UPDATE memo_shares
     SET view_count = view_count + 1, last_viewed_at = ?
     WHERE token = ?
     RETURNING view_count, last_viewed_at`,
  ).bind(now, token).first<{ view_count: number; last_viewed_at: string | null }>();
  return row
    ? { viewCount: Number(row.view_count ?? 0), lastViewedAt: row.last_viewed_at ?? now }
    : null;
};

/** Counts note content served to a visitor. A failed write never blocks reading the note. */
export const recordMemoShareView = async (db: DatabaseAdapter, token: string) => {
  try {
    return await incrementMemoShareView(db, token);
  } catch (error) {
    console.warn("Could not record a shared note view", error);
    return null;
  }
};
