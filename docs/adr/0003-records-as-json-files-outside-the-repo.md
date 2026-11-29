---
status: accepted
---

# Keep durable records as JSON files in a data folder outside the repo

Trade Ideas, and later the Order Journal, are records the user keeps for years. They must survive a browser reset, a fresh clone and `git clean`, and they must be in the Mac's backups. They are stored as plain JSON files in one data folder outside the repo: `~/Library/Application Support/Trading App/` by default, or `TRADING_DATA_DIR` if that is set. Each record type gets its own subfolder, such as `trade-ideas/`, with one file per record. Every write goes to a temporary file that is then renamed, so a crash never leaves a half-written record.

There is one user and one local server process, and a handful of records a week. At that scale a database adds a dependency and a migration story without solving a real problem. Files can be read, diffed and backed up with ordinary tools. Each file carries a schema version so later changes can be migrated on read.

## Considered Options

- Browser localStorage, as the Rebalance tab uses: rejected. It is lost on a browser reset, the server cannot read it, and it is not in backups.
- SQLite: rejected for now. It needs either a native dependency or Node's built-in module, and the app has no queries that need it. Revisit if the Order Journal needs queries across thousands of records.
- Files inside the repo (for example `.cache/`): rejected. They are too easy to delete with `git clean`, and real Account data does not belong next to the code.
