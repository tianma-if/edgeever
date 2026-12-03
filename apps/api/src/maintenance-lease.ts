import { createId, isoNow } from "./entity-utils";
import type { DatabaseAdapter } from "./storage-contract";

/**
 * Acquires a time-bounded lease row in `maintenance_leases`. Returns the
 * lease owner id on success, or `null` if an unexpired lease is held.
 */
export const acquireMaintenanceLease = async (
  db: DatabaseAdapter,
  name: string,
  leaseMs: number,
) => {
  const ownerId = createId("lease");
  const acquiredAt = isoNow();
  const expiresAt = new Date(Date.now() + leaseMs).toISOString();
  const acquired = await db.prepare(
    `INSERT INTO maintenance_leases (name, owner_id, acquired_at, expires_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET
       owner_id = excluded.owner_id,
       acquired_at = excluded.acquired_at,
       expires_at = excluded.expires_at
     WHERE maintenance_leases.expires_at <= excluded.acquired_at
     RETURNING owner_id`,
  ).bind(name, ownerId, acquiredAt, expiresAt).first<{ owner_id: string }>();

  return acquired?.owner_id === ownerId ? ownerId : null;
};

/** Releases a previously acquired maintenance lease owned by `ownerId`. */
export const releaseMaintenanceLease = async (
  db: DatabaseAdapter,
  name: string,
  ownerId: string,
) => {
  await db.prepare(
    `DELETE FROM maintenance_leases WHERE name = ? AND owner_id = ?`,
  ).bind(name, ownerId).run();
};
