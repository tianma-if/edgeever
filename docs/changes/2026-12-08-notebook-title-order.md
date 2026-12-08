# Notebook sorting (#944)

Notebook lists remember the chosen mode on this client and inherit the global setting until a mode is chosen. Other views continue to use the global setting. Title lists put pinned notes first, order leading Arabic section numbers and common Chinese section markers numerically, then break ties by descending update time and ID.

Check ascending and descending pages against the complete ordered list, including empty titles, ties and renames. Check two notebooks after switching and reloading. A mismatched cursor or cache comparator can skip notes. Preserve the old cursor order for in-flight lists. Roll back application code to restore the former sorting behavior. Existing data and notebook records require no destructive conversion.

## Database upgrade

Migration 0113 defines the SQLite section key. Migration 0114 creates an empty feed and its workspace and notebook indexes. Memo writes maintain entries transactionally. A maintenance tick advances a primary-key checkpoint by at most 25 notes, including deleted ones. Workers run a tick every five minutes. Self-hosted instances also advance the checkpoint on their maintenance timer.

The API keeps the previous literal title order during backfill. Once the checkpoint clears, new lists use the index. Each continuation cursor carries its original ordering, including pre-upgrade cursors. Desktop SQLite can compute the same key directly for older notes. Restore the previous application version to roll back; retain the additive database objects and reopen paginated lists.
