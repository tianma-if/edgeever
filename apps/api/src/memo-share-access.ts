import { isoNow } from "./entity-utils";
import type { DatabaseAdapter } from "./storage-contract";

/** Expiry is decided on the server only; stored values are normalized UTC ISO strings. */
export const isMemoShareExpired = (expiresAt: string | null | undefined, now = isoNow()) =>
  Boolean(expiresAt) && (expiresAt as string) <= now;

export type ShareViewCountResult =
  | { tracked: true; viewCount: number; lastViewedAt: string }
  | { tracked: false };

/** Atomically records one successful content view and returns the stored counter. */
export const incrementMemoShareView = async (
  db: DatabaseAdapter,
  token: string,
  trackViews = false,
): Promise<ShareViewCountResult | null> => {
  if (!trackViews) return { tracked: false };
  const now = isoNow();
  const row = await db.prepare(
    `UPDATE memo_shares
     SET view_count = view_count + 1, last_viewed_at = ?
     WHERE token = ? AND track_views = 1
     RETURNING view_count, last_viewed_at`,
  ).bind(now, token).first<{ view_count: number; last_viewed_at: string | null }>();
  return row
    ? { tracked: true, viewCount: Number(row.view_count ?? 0), lastViewedAt: row.last_viewed_at ?? now }
    : null;
};

/** Counts note content served to a visitor. A failed write never blocks reading the note. */
export const recordMemoShareView = async (db: DatabaseAdapter, token: string, trackViews = false) => {
  if (!trackViews) return { tracked: false } as const;
  try {
    return await incrementMemoShareView(db, token, true);
  } catch (error) {
    console.warn("Could not record a shared note view", error);
    return null;
  }
};
