# VisitorPass

Visitor management for sites with a limited number of places. Visits are registered beforehand, and a check-in is only allowed when every
rule agrees.

Backend only: a TypeScript HTTP API on Node.js with Fastify, Drizzle ORM and SQLite
(better-sqlite3), split into domain, application, infrastructure and api layers, with Vitest
unit and integration tests.

## When somebody may come in

A check-in is refused for the first of these reasons that applies. The refusal is recorded.

| Reason | Rule |
| --- | --- |
| `Evacuation` | The site is being evacuated |
| `OutsideWindow` | It is before or after the expected time |
| `OnDenyList` | The email of the visitor is on the deny list, for this site or for all of them |
| `NoAccess` | The visitor type can't enter any zone of the site any more |
| `AlreadyOnSite` | Somebody with the same email is already there |
| `SiteFull` | The site has as many visitors as it takes. Employees don't count |

A visit lasts at most 24 hours. A badge keeps the zones it was given at check-in, also when the visitor type changes later.

## What is built

- **Sites** with zones and a maximum occupancy.
- **Hosts** and **visitor types** with the zones each type may enter.
- **Deny list** for one site or all sites, with a reason and an optional last day.
- **Visits** with an expected time window, registered one at a time or for a group. The statuses are `Expected`, `OnSite`, `Left`, `Missed`
  and `Cancelled`. Any other change of status is rejected with `409 Conflict`.
- **Check-in and check-out** with a badge code that is never used twice. A visitor who is on site can be given more time.
- **Overstays**: a background job flags visitors who should have left, once for each time, and closes visits that nobody came for.
- **Evacuation**: a list of everybody on site, also as CSV, and a roll call that shows who is still missing. Nobody can check in during it.
- **History** per site and host, with totals for a period.
- **One writer at a time**: every write runs in one SQLite transaction that takes the write lock before it reads, so two visitors can't
  both take the last place. Saving a stale copy returns `409 Conflict`.
- **Audit trail**: every insert, update and delete is written to an audit table in the same transaction, with the
  changed values, the time and the actor from the `X-Actor` header. Entity types are the class names, such as
  `Site`, `Zone`, `Host`, `VisitorType`, `ZoneAccess`, `DenyEntry`, `Visit`, `Denial`, `Evacuation` and `Evacuee`.
- **Domain events**, published after the transaction commits to any handler registered on the event dispatcher:
  - `VisitorCheckedIn`, with the badge code;
  - `VisitorOverstayed`, when the job finds a visitor who should have left;
  - `CheckInDenied`, with the reason;
  - `SiteAtCapacity`, when a visitor takes the last place.

  The server only logs them; they are the hook for the features below.
- **Lists**: every list endpoint supports filters plus `page` and `pageSize` (max 100).
- **Seed data**: two sites, one of them full, a week of visits in every status, refused check-ins, an overstay and an evacuation drill.

## Not built yet

These are deliberately left for later. The domain events above and the design leave room for them:

- ID scanning
- Photos
- Agreement signing
- Host notifications
- Door hardware integration
- Recurring contractors with inductions

Authentication is also outside the current scope: the `X-Actor` header only labels audit entries and records.

## Requirements

- Node.js 22 or later, with npm

## Build, run and test

From the repository root:

```bash
npm install
npm run build
npm test
npm start
```

`npm test` runs the unit and integration tests; `npm run test:unit` and `npm run test:integration` run one
group, and `npm run typecheck` checks the types of the source and the tests. `npm run dev` starts the API
from the TypeScript sources without a build.

The API listens on `http://localhost:5103`. On start-up it applies the migrations in `drizzle/` to a SQLite
file named `visitorpass.db` in the current folder, then loads the seed data if the database is empty. Delete
the file to start over.

Settings are read from environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `5103` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to listen on |
| `DATABASE_PATH` | `visitorpass.db` | SQLite database file |
| `SEED_SAMPLE_DATA` | `true` | Load sample data into an empty database |
| `OVERSTAY_CHECK_SECONDS` | `60` | Pause between two runs of the job that flags overstays |
| `LOG_LEVEL` | `info` | Log level (`fatal`, `error`, `warn`, `info`, `debug`) |

To add a migration after changing `src/infrastructure/persistence/schema.ts`:

```bash
npm run db:generate
```

## Example requests

The ids refer to the seed data in a new database: site 1 has room, site 2 is full, and visit 20 is waiting for a place there.

```bash
FROM=$(node -p "new Date().toISOString()")
UNTIL=$(node -p "new Date(Date.now() + 3 * 3600000).toISOString()")

# Who is on site, and who has been there
curl http://localhost:5103/api/sites/1/on-site
curl http://localhost:5103/api/sites/1/on-site/export
curl "http://localhost:5103/api/sites/1/visits?status=Left"

# Register a visitor and let them in
curl -X POST http://localhost:5103/api/visits -H "X-Actor: user1" -H "Content-Type: application/json" \
     -d '{"visitorName":"Visitor 030","email":"visitor30@example.com","company":"Company A","siteId":1,"hostId":1,"visitorTypeId":1,"expectedFrom":"'$FROM'","expectedUntil":"'$UNTIL'"}'
curl -X POST http://localhost:5103/api/visits/24/check-in -H "X-Actor: user2"

# Register two visitors for the same appointment
curl -X POST http://localhost:5103/api/group-visits -H "X-Actor: user1" -H "Content-Type: application/json" \
     -d '{"siteId":1,"hostId":2,"visitorTypeId":2,"expectedFrom":"'$FROM'","expectedUntil":"'$UNTIL'","visitors":[{"visitorName":"Visitor 031","email":"visitor31@example.com"},{"visitorName":"Visitor 032","email":"visitor32@example.com"}]}'

# The other site is full until somebody leaves
curl -X POST http://localhost:5103/api/visits/20/check-in -H "X-Actor: user2"
curl -X POST http://localhost:5103/api/visits/19/check-out -H "X-Actor: user2"
curl -X POST http://localhost:5103/api/visits/20/check-in -H "X-Actor: user2"
curl "http://localhost:5103/api/denials?siteId=2"

# Give a visitor who stayed too long more time
curl "http://localhost:5103/api/visits?status=OnSite&isOverstay=true"
curl -X POST http://localhost:5103/api/visits/16/extend -H "X-Actor: user2" -H "Content-Type: application/json" -d '{"until":"'$UNTIL'"}'

# Evacuate the site and tick somebody off
curl -X POST http://localhost:5103/api/sites/1/evacuations -H "X-Actor: user2"
curl -X POST http://localhost:5103/api/evacuations/2/safe/24 -H "X-Actor: user2"
curl -X POST http://localhost:5103/api/evacuations/2/end -H "X-Actor: user2"

# Totals per host, and what happened to a visit
curl "http://localhost:5103/api/visit-totals?by=Host"
curl "http://localhost:5103/api/audit?entityType=Visit&entityId=24"
```

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/sites` | List (`search`, `isActive`, paging) |
| GET | `/api/sites/{id}` | One site with its zones and the number of visitors |
| GET | `/api/sites/{id}/on-site` | Everybody on site |
| GET | `/api/sites/{id}/on-site/export` | The same as CSV |
| GET | `/api/sites/{id}/visits` | History of a site (the filters of visits) |
| POST | `/api/sites` | Create (`code`, `name`, `maxOccupancy`, optional `zones`) |
| PUT | `/api/sites/{id}` | Change (`name`, `maxOccupancy`) |
| POST | `/api/sites/{id}/activate`, `/deactivate` | Change the active flag |
| POST | `/api/sites/{id}/zones` | Add a zone (`name`) |
| PUT | `/api/sites/{id}/zones/{zoneId}` | Rename a zone |
| DELETE | `/api/sites/{id}/zones/{zoneId}` | Remove a zone |
| POST | `/api/sites/{id}/evacuations` | Start a roll call of everybody on site |
| GET | `/api/evacuations` | List (`siteId`, `isRunning`, paging) |
| GET | `/api/evacuations/{id}` | One roll call, with who is missing first |
| POST | `/api/evacuations/{id}/safe/{visitId}` | Tick a visitor off |
| POST | `/api/evacuations/{id}/end` | End it |
| GET | `/api/hosts` | List (`search`, `isActive`, paging) |
| GET | `/api/hosts/{id}` | One host |
| GET | `/api/hosts/{id}/visits` | History of a host (the filters of visits) |
| POST | `/api/hosts` | Create (`name`, `email`, optional `department`) |
| PUT | `/api/hosts/{id}` | Change |
| POST | `/api/hosts/{id}/activate`, `/deactivate` | Change the active flag |
| GET | `/api/visitor-types` | List (`search`, `isActive`, paging) |
| GET | `/api/visitor-types/{id}` | One visitor type |
| POST | `/api/visitor-types` | Create (`code`, `name`, `zoneIds`) |
| PUT | `/api/visitor-types/{id}` | Change (`name`, `zoneIds`) |
| POST | `/api/visitor-types/{id}/activate`, `/deactivate` | Change the active flag |
| GET | `/api/deny-list` | List (`search`, `siteId`, `isActive`, paging) |
| POST | `/api/deny-list` | Add somebody (`email`, `reason`, optional `siteId` and `until`) |
| POST | `/api/deny-list/{id}/lift` | Lift it |
| GET | `/api/visits` | List (`search`, `siteId`, `hostId`, `status`, `isOverstay`, `from`, `to`, paging) |
| GET | `/api/visits/{id}` | One visit |
| POST | `/api/visits` | Register (`visitorName`, `email`, `siteId`, `hostId`, `visitorTypeId`, `expectedFrom`, `expectedUntil`, optional `company`) |
| POST | `/api/group-visits` | Register several `visitors` for one appointment |
| PUT | `/api/visits/{id}` | Change an expected visit |
| POST | `/api/visits/{id}/cancel` | Cancel |
| POST | `/api/visits/{id}/check-in` | Check in |
| POST | `/api/visits/{id}/check-out` | Check out |
| POST | `/api/visits/{id}/extend` | Give a visitor on site more time (`until`) |
| GET | `/api/visit-totals` | Totals per site or host (`by`, `from`, `to`, paging) |
| GET | `/api/badges/{code}` | Whose badge it is |
| POST | `/api/badges/{code}/check-out` | Check out with a badge |
| GET | `/api/denials` | Refused check-ins (`siteId`, `visitId`, `reason`, `from`, `to`, paging) |
| POST | `/api/overstay-checks` | Flag overstays now |
| GET | `/api/audit` | Audit entries (`entityType`, `entityId`, `action`, `actor`, `from`, `to`, paging) |

Errors use problem details:

- `400` for invalid input, with field errors, and for unreadable bodies or query values.
- `404` for unknown records.
- `409` for invalid status changes, with a `code`, and for duplicates and stale updates.
- `422` for broken business rules, with a `code` such as `check_in_denied`,
  `invalid_window` or `no_access`.

## Project layout

```
src/
  domain/          Sites, people, visits, check-in rules, evacuations
  application/     Use cases, request validation, paging, DTOs, repository ports
  infrastructure/  Drizzle schema and repositories, change tracking with audit, events, overstay job, seed data
  api/             Fastify routes, error mapping, settings, server start-up
drizzle/           Generated SQL migrations
test/
  unit/            Domain and validation rules, no database
  integration/     The HTTP API against an in-memory SQLite database, including concurrent requests
```

The calculations live in plain functions and classes without database access. Routes only read the request
and call an application service. Times come from a `Clock`, so tests use a manual clock.

## License

Released under the MIT License. See [LICENSE](LICENSE).
