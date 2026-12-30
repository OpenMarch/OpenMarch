# 0027: An edit sends its statements in batches

- Status: accepted
- Date: 2026-12-22

## Context

The renderer runs every statement of an edit through `sql:proxy`, one IPC call (a worker message on
the web) per statement. Moving 180 performers wrote 180 rows in 180 calls, and
`transactionWithHistory` added about 40 more around them for the undo group, Held marks, the
commit-time checks and the change log. Each call also prepared its statement again, and preparing
a statement that fires triggers costs more than running it.

## Decision

- **One more channel, `sql:exec-batch`**, on the editor's preload only (`sqlExecBatch`). It takes
  statements, each with one or more sets of parameters, and runs them in order in one synchronous
  call on the connection `sql:proxy` uses. The first failure throws, and nothing after it runs.
- **It only runs inside a transaction** the renderer has already opened over `sql:proxy`, and
  refuses otherwise. The renderer still begins, commits and rolls back, so a failure part way rolls
  the whole edit back as before.
- **It accepts less than `sql:proxy`**: statements starting with `SELECT`, `WITH`, `INSERT`,
  `UPDATE`, `DELETE` or `REPLACE`. It is refused while an open suspends the renderer's SQL. The 3D
  View window has no access to it.
- **`batchInTransaction(tx, queries)`** (`src/db-functions/transactionBatch.ts`) is the one way
  to use it. It takes Drizzle queries and returns what awaiting each would. Without a batch (the
  conversion worker, a connection outside a transaction) it awaits them one at a time.
- **The commit-time checks all still run**, on every edit, in the same transaction. Batching changes
  how statements travel, never which ones run.
- **The shared connection keeps up to 500 prepared statements**
  (`electron/database/statementCache.ts`). They go when the connection closes, when the file's
  schema version changes and after any statement that isn't a plain read or write.
- **An edit may take positions from the resolver in memory, never on trust**
  (`src/timeline/committedResolver.ts`). A drop or nudge needs to know where the marchers are before
  it writes. The views' resolver answers for the tables only when, inside the edit's transaction,
  the change log is empty, all of its triggers are there, every drained batch was delivered, and the
  resolver is the same afterwards. Otherwise the edit reads the tables. Query caches and stores are
  never a guard.

## Consequences

- Moving 180 performers takes 17 calls inside its transaction instead of 223, however many
  performers move (up to 1,000 per call).
- A batch holds the main process, or the web editor's worker, until it ends. The limit of 1,000
  statements per call bounds that.
- Undo and redo still send one statement at a time. They gain only from the kept statements.
- An error's text names `sql:exec-batch` where it named `sql:proxy`. Its code is the same.

## Verification

- `src/db-functions/__test__/batchedEditWrites.test.ts` runs the same edits batched and one at a time
  and compares every row, undo row, change-log row and error.
- `src/timeline/__test__/committedResolver.test.ts` compares the resolver in memory with one built
  from the tables, after random edits and after every known way to change the tables without it.
- `electron/database/__test__/sqlExecBatch.test.ts` and `statementCache.test.ts` cover refusals,
  failures part way, schema changes and switching shows.
