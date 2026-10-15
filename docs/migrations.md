# Database migrations (node-pg-migrate)

Schema changes from Phase 2 onward are managed with
[node-pg-migrate](https://github.com/salsita/node-pg-migrate). The historical
`docs/sql/schema.sql` + `docs/sql/migrations/001…004` files remain the
**baseline**; everything new goes into the `migrations/` directory.

## Why `.sql` files

The package is ESM (`"type": "module"`), but node-pg-migrate loads `.js`
migration files with CommonJS `require`. To stay independent of that, all
migrations here are plain **SQL** files, executed inside a single transaction:

```sql
-- Up Migration
CREATE TABLE example (...);

-- Down Migration
DROP TABLE example;
```

Both sections are required (a missing `-- Down Migration` disables `down`).

> Only migration files may live in `migrations/`. Every non-dotfile in that
> directory is treated as a migration, so notes/READMEs belong here in `docs/`.

## Connection

`node-pg-migrate.config.cjs` reads `DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD`
— the same variables as `config/db.js`.

## Commands

```bash
npm run migrate:create -- add_something   # scaffold migrations/<ts>_add_something.sql
npm run migrate:up                        # apply pending migrations
npm run migrate:down                      # roll back the last migration
```

> **Before running any migration against a database with real data, take a
> backup** (e.g. `pg_dump`). Migrations are transactional, but `--down` on a
> migration that dropped a column cannot restore the data.

## Applying to a fresh database

The baseline is applied first, then the migrations:

```bash
psql "$DATABASE_URL" -f docs/sql/schema.sql
npm run migrate:up
```
