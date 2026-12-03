# AvFast.online — agent context
Labour management for construction sites (see README). Single organisation; roles admin / supervisor (own sites, no money) / viewer.

## Locked decisions
- Package names stay `@afb/*` and dependency lists stay identical: `pnpm-lock.yaml` came from AskForBooking and Docker builds use `--frozen-lockfile`. Adding a dependency means regenerating the lockfile with network.
- DB access is raw SQL with postgres.js (`apps/api/src/db.ts`), snake_case end to end (API JSON = column names). Migrations are plain `apps/api/migrations/NNN_*.sql`, applied once each by `src/migrate.ts`.
- Money numeric(12,2), hours numeric(6,2), `date` columns are IST work dates, `timestamptz` instants. Outstanding is computed, never stored.
- All attendance maths lives in `packages/shared/src/attendance.ts` (`calcDays`, `payFor`) and `apps/api/src/services/compute.ts`. Change it only with tests.
- `/iclock/*` is public (devices cannot sign in) and must stay reachable over plain HTTP — see `deploy/nginx-https.conf`.
- Masters were imported once from avfast.in (`deploy/import-ac.sh`, matched by `ac_id`); after that they are edited here.
- Dates in the UI: `components/DateInput.tsx` only (dd-mm-yyyy).

## Tests
- `pnpm --filter @afb/shared test` — unit (node --experimental-strip-types).
- `apps/api/test/integration.test.ts` — real PostgreSQL: set DATABASE_URL to an empty DB with migrations applied, then `node --test` on the esbuild bundle.
