# Notes API — build plan

A small-team note service. One Hono process, Postgres, and bearer sessions. We build one milestone, watch its tests pass, then continue. A phase is done only when `pnpm test` is green for every test from that phase and every earlier phase.

Status: Milestone 4.3 is implemented. Tests through `tests/notes-list.test.ts` pass. Waiting on acceptance before Phase 5.

## How we work

1. Start the next milestone only after the current one is accepted and its tests pass.
2. Tests call the HTTP API through `app.request`. A helper that passes while the route is wrong does not finish a milestone.
3. Later milestones may add tests. They do not weaken, skip, or delete an earlier test.
4. Each accepted milestone is one commit. The assignment asks reviewers to read the history.
5. The root `README.md` stays a pointer to this file until milestone 5.2, which replaces it with the reviewer README.

## Decisions

1. The repo is one package. TypeScript, Node 22, pnpm, Hono, Drizzle, Zod, and Vitest. No web app, Turborepo, tRPC, or Better Auth.
2. Accounts are email and password. Passwords are hashed with Node `scrypt`. A session is 32 random bytes, returned once as `Authorization: Bearer`. The database stores the SHA-256 of the token. Sessions last 30 days. Logout deletes the row.
3. Every note belongs to one team. Signup creates a personal team named with the user's name and an owner membership in the same transaction. That team stays single-member.
4. Sharing is a separate team. The creator is the owner. The owner adds someone who already has an account, and that person joins as a member. Both roles can create, edit, and delete notes. Only the owner can add or remove members.
5. A caller who is outside a team gets `404` and the message `Not found.` The body does not include the team name or any note title. This covers the team, its member list, and its notes.
6. A member who is not the owner gets `403` for member changes. They already know the team exists.
7. A note write sends the `updatedAt` it read. A mismatch returns `409` and the current note. The stored note stays as it was.
8. Notes are a title and plain text. The list returns full notes, newest `updatedAt` first, then `id`. The default limit is 50. `q` matches the title only.
9. Login uses one failure for an unknown email and a wrong password. Signup can say the email is taken. Adding a member can say that an owner-typed email has no account. A non-member probing a team cannot.
10. `createApp` takes the database and an optional `now`. Tests do not listen on a port and do not sleep to expire a session.

## Stack

| Piece | Choice |
| --- | --- |
| Runtime | Node 22, pnpm 10.17.1 |
| HTTP | Hono, `@hono/node-server`, port 8080 |
| Data | Postgres 16 in Docker Compose, Drizzle migrations |
| Validation | Zod on input |
| Passwords | `node:crypto` scrypt |
| Tests | Vitest, `TEST_DATABASE_URL` |

Local URLs:

```text
DATABASE_URL=postgresql://notes:notes@localhost:5432/notes
TEST_DATABASE_URL=postgresql://notes:notes@localhost:5432/notes_test
```

`pnpm test` requires the test database. A missing `TEST_DATABASE_URL` fails the suite. Tests truncate `notes`, `memberships`, `sessions`, `teams`, and `users` between cases.

## API

Errors:

```json
{ "error": { "code": "VALIDATION", "message": "..." } }
```

Codes are `VALIDATION` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), and `CONFLICT` (409).

| Method | Path | Who |
| --- | --- | --- |
| `GET` | `/health` | Anyone |
| `POST` | `/api/signup` | Anyone |
| `POST` | `/api/login` | Anyone |
| `POST` | `/api/logout` | The session |
| `GET` | `/api/me` | The session |
| `POST` | `/api/teams` | The session |
| `GET` | `/api/teams` | The session |
| `GET` | `/api/teams/:teamId` | A member |
| `POST` | `/api/teams/:teamId/members` | An owner of a shared team |
| `DELETE` | `/api/teams/:teamId/members/:userId` | An owner |
| `POST` | `/api/teams/:teamId/notes` | A member |
| `GET` | `/api/teams/:teamId/notes` | A member |
| `GET` | `/api/teams/:teamId/notes/:noteId` | A member |
| `PATCH` | `/api/teams/:teamId/notes/:noteId` | A member |
| `DELETE` | `/api/teams/:teamId/notes/:noteId` | A member |

Signup and login return `{ user: { id, email, name }, token }`. The token is absent from later responses. `GET /api/me` returns `{ user }`.

A team is `{ id, name, personal, role }`. `GET /api/teams/:teamId` also returns `members: [{ userId, name, email, role }]`.

A note is `{ id, teamId, authorId, title, body, createdAt, updatedAt }`.

Limits: name 1–80, email normalized by trim and lowercase, password at least 8, title 1–200 after trim, body 0–50,000, list `limit` 1–100, `q` at most 200 characters. `%` and `_` in `q` are literal.

## Schema

`users`: id, email, name, password hash, timestamps. Email is unique.

`sessions`: id, user id, token hash, expires at, created at. Token hash is unique.

`teams`: id, name, personal, timestamps.

`memberships`: id, team id, user id, role (`owner` or `member`), timestamps. Unique on team and user.

`notes`: id, team id, author id, title, body, timestamps.

Ids are UUIDs. Timestamps are `timestamptz`.

## Phases

| Phase | Outcome | Gate |
| --- | --- | --- |
| 0 | This plan is accepted | We start Phase 1 |
| 1 | The process boots and migrations apply | `tests/health.test.ts`, `tests/db.test.ts` |
| 2 | A person can sign up, log in, and log out | Phase 1 plus `tests/signup.test.ts`, `tests/session.test.ts` |
| 3 | Notes will be reachable only through a team | Phase 2 plus `tests/personal-team.test.ts`, `tests/teams.test.ts`, `tests/members.test.ts` |
| 4 | Members can write notes, and other teams cannot see them | Phase 3 plus `tests/notes-create.test.ts`, `tests/notes-write.test.ts`, `tests/notes-list.test.ts` |
| 5 | A reviewer can run the seed and read the tradeoffs | The full suite, including `tests/seed.test.ts` and `tests/readme.test.ts` |

## Phase 0 — Accept the plan

No application code and no Vitest suite.

**Done when**

- The decisions above are the ones we implement.
- Phase 1 is allowed to start.

## Phase 1 — The service boots

### Milestone 1.1 — Process

**Build**

- `package.json`, `tsconfig.json`, and the Hono app.
- `createApp()` and `src/server.ts` listening on `PORT` or 8080.
- `GET /health` returns `{ ok: true }`.
- Any other path returns 404 with `{ error: { code: "NOT_FOUND", message: "Not found." } }`.

**Tests** in `tests/health.test.ts`

- `GET /health` returns 200 and `{ ok: true }`.
- `GET /missing` returns 404, `NOT_FOUND`, and `Not found.`

**Commit:** `add a Hono service with a health check`

### Milestone 1.2 — Database

**Build**

- `docker-compose.yml` for Postgres 16, database `notes`, and an init script that also creates `notes_test`.
- `.env.example` with the two URLs.
- Drizzle client. A missing `DATABASE_URL` throws an error that names `DATABASE_URL`.
- An empty migration pipeline that can apply twice.
- `pnpm test` runs Vitest. `pnpm db:migrate` applies migrations.

**Tests** in `tests/db.test.ts`

- Calling the env reader without `DATABASE_URL` throws, and the message includes `DATABASE_URL`.
- Migrations apply against `TEST_DATABASE_URL`.
- Applying them again succeeds.
- A `select 1` through the Drizzle client returns 1.

**Done when**

- `docker compose up -d`, then `pnpm test`, exits 0.
- `tests/health.test.ts` still passes.

**Commit:** `connect Drizzle to Postgres`

## Phase 2 — Accounts

### Milestone 2.1 — Signup

**Build**

- `users` and `sessions` migrations.
- `POST /api/signup` with `email`, `password`, and `name`.
- Normalize the email. Hash the password. Create the session. Return the user and the raw token.
- Reject a duplicate email with 409. Reject a bad email, a short password, or a bad name with 400.

**Tests** in `tests/signup.test.ts`

- A valid signup returns 201 with `user.id`, the lowercased email, `user.name`, and a token.
- The JSON has no field named `password`, `passwordHash`, or `hash`.
- The stored password column is not the submitted password.
- `GET /api/me` with that bearer token returns the same user.
- A second signup with the same email in different case returns 409 `CONFLICT`.
- `not-an-email`, a 7-character password, an empty name, and a name longer than 80 return 400 `VALIDATION`.

**Commit:** `sign up with a hashed password and a bearer session`

### Milestone 2.2 — Login, logout, expiry

**Build**

- `POST /api/login` returns a new token.
- Unknown email and wrong password share 401 and the message `Email or password is wrong.`
- `POST /api/logout` deletes the current session and returns 204.
- A missing header, a malformed header, an unknown token, and an expired token return 401 `UNAUTHORIZED`.
- Expiry uses the injected clock.

**Tests** in `tests/session.test.ts`

- Login with the signup password returns 200, a token, and the user.
- `GET /api/me` accepts that token.
- Login for an unknown email and login with the wrong password return the same status and the same message.
- Logout returns 204, and `GET /api/me` with that token then returns 401.
- No header, `Bearer`, and a random token return 401.
- A session whose expiry is before `now` returns 401.
- The `sessions` row for a login does not contain the raw token.

**Done when**

- `pnpm test` passes, including Phase 1 and `tests/signup.test.ts`.

**Commit:** `log in, log out, and reject expired sessions`

## Phase 3 — Teams

### Milestone 3.1 — Personal team

**Build**

- `teams` and `memberships` migrations.
- Signup creates a personal team and an owner membership with the user. Failure rolls both back, and it rolls the user back too.

**Tests** in `tests/personal-team.test.ts`

- After signup, `GET /api/teams` returns one team.
- That team has `personal: true`, `role: "owner"`, and the user's name.
- A second signup receives a different team id.
- The first user still sees only their own team.

**Commit:** `create a personal team on signup`

### Milestone 3.2 — Shared teams

**Build**

- `POST /api/teams` with `name`. The caller becomes the owner. `personal` is false.
- `GET /api/teams` returns only teams of the caller.
- `GET /api/teams/:teamId` returns the team and its members when the caller is a member.
- Anyone else, including an unknown id, gets the same 404.

**Tests** in `tests/teams.test.ts`

- Creating a team returns 201, `personal: false`, and `role: "owner"`.
- No token returns 401.
- An empty name and an 81-character name return 400.
- The list contains the personal team and the new team, and it does not contain another user's team.
- The owner can fetch the team. The members array contains the owner.
- A different user fetching that id receives 404, `Not found.`, and a body that does not contain the team name.
- A random team id returns that same status and message.

**Commit:** `create and list teams`

### Milestone 3.3 — Members

**Build**

- `POST /api/teams/:teamId/members` with `email` adds an existing user as `member`.
- Check order: session, then membership in this team, then owner, then personal team, then account lookup, then duplicate.
- A caller who is not on the team always gets `Not found.`, whether or not the email has an account.
- An owner typing an unknown email gets 404 `No account with that email.`
- A duplicate member gets 409.
- A personal team gets 409 `Create a team to share notes.`
- A member who is not the owner gets 403 `Only an owner can change members.`
- `DELETE` removes a member. The owner cannot remove their own last-owner row: 409 `A team needs an owner.`

**Tests** in `tests/members.test.ts`

- The owner adds an existing user. The response role is `member`.
- That user sees the shared team and does not see the owner's personal team.
- An unknown email returns 404 `No account with that email.`
- Adding the same user again returns 409.
- A non-owner member receives 403, and no membership is created.
- A user outside the team receives 404 `Not found.` for an email that exists and for one that does not. The two bodies match.
- Adding a member to a personal team returns 409, and the team still has one member.
- The owner removes a member. That user's following fetch of the team returns 404.
- The owner removing themselves returns 409, and they remain the owner.
- A member removing the owner returns 403, and the owner remains.
- The owner of team A adding a member to team B receives 404, and team B is unchanged.

**Done when**

- `pnpm test` passes through `tests/members.test.ts`.

**Commit:** `add and remove team members`

## Phase 4 — Notes

### Milestone 4.1 — Create and list

**Build**

- `notes` migration.
- `POST /api/teams/:teamId/notes` with `title` and `body`. The author is the caller. Any member, including the owner, can create one.
- `GET /api/teams/:teamId/notes` lists that team's notes, `updatedAt` descending, `id` descending.
- A caller who is not a member receives 404 `Not found.` and no titles.

**Tests** in `tests/notes-create.test.ts`

- A member creates a note and receives 201. `authorId` is the caller. `teamId` is the path team.
- The owner can create a note on the personal team.
- The list returns the team's notes in `updatedAt` order, then `id`.
- A member of another team does not see those notes on their own team list.
- A non-member listing the team receives 404 `Not found.` and a body with no note title.
- No token returns 401.
- A blank title, a title over 200 characters, and a body over 50,000 characters return 400.
- An empty body returns 201.

**Commit:** `create and list team notes`

### Milestone 4.2 — Read, update, delete

**Build**

- `GET`, `PATCH`, and `DELETE` for one note. The note's team must be the team in the path.
- `PATCH` accepts `title`, `body`, or both, plus `updatedAt`. This milestone's patch uses the current `updatedAt` and succeeds. The conflict rule is milestone 4.3.
- Any member may change or delete any note on the team.
- A non-member receives 404, and the stored note stays.

**Tests** in `tests/notes-write.test.ts`

- The author can fetch one note.
- Fetching a note id under a different team path returns 404, even when the caller belongs to the note's real team.
- A non-member fetch returns 404 `Not found.` and a body without the title.
- A patch of title and body returns the new text and a later `updatedAt`.
- A member can patch a note the owner wrote.
- A non-member patch returns 404, and a member's following fetch still shows the old title and body.
- Delete returns 204. A following fetch returns 404.
- A non-member delete returns 404, and a member can still fetch the note.

**Commit:** `update and delete notes inside the team`

### Milestone 4.3 — Conflicts, search, and limit

**Build**

- `PATCH` requires `updatedAt`. A stale value returns 409 `This note was updated. Reload it and try again.` and the current note. The row does not change.
- `limit` defaults to 50 and must be from 1 to 100.
- `q` filters by title, case-insensitive, with `%` and `_` escaped.

**Tests** in `tests/notes-list.test.ts`

- A patch without `updatedAt` returns 400.
- A patch with an older `updatedAt` returns 409 and the current note. The stored body is unchanged.
- A patch that sends the `updatedAt` from that 409 succeeds.
- Three notes and `limit=2` return two, and they are the two most recently updated.
- `limit=0` and `limit=101` return 400.
- `q=plan` matches `Planning notes` and does not match a note whose title is `Other` and whose body contains `plan`.
- A title that exists only on another team is absent.
- A note titled `100% done` is returned for `q=%25%20done` after decoding (`% done`). `q=%25` is a literal percent and does not return a note titled `other`.

**Done when**

- `pnpm test` passes through `tests/notes-list.test.ts`.
- A member of team A still cannot read, list, patch, or delete team B's notes.

**Commit:** `reject stale note writes and search titles`

## Phase 5 — Reviewer package

### Milestone 5.1 — Seed

**Build**

- `pnpm db:seed` is safe to run twice.
- Ada owns the shared team `Platform` and her personal team. Grace is a member of `Platform` and owns her own personal team.
- Ada's personal team has a note. `Platform` has a note.
- Documented passwords are `password-ada` and `password-grace`. Emails are `ada@example.com` and `grace@example.com`.

**Tests** in `tests/seed.test.ts`

- After the seed runs on the test database, login works for both documented passwords.
- Ada sees `Platform` and her personal team. Grace sees `Platform` and her personal team.
- Grace receives 404 for Ada's personal note, and the body does not contain that title.
- Ada can fetch the `Platform` note.
- Running the seed again leaves one user per email, one `Platform` team, and one `Platform` note.

**Commit:** `seed two teams and a note on each`

### Milestone 5.2 — README

**Build**

- Replace the root README with the reviewer document.
- How to start Postgres, migrate, seed, run, and test.
- Curl examples for signup, creating a team, adding Grace, and the 404 Ada gets for Grace's personal note. Use the seed accounts.
- Three design choices: team membership as the only access rule, `404` outside the team, and plain text plus `updatedAt`.
- A "With more time" section taken from the list below.
- This plan stays in `docs/plan.md`.

**Tests** in `tests/readme.test.ts`

- `README.md` has the headings `## Design choices` and `## With more time`.
- It names `ada@example.com`, `grace@example.com`, `docker compose up -d`, `pnpm install`, and `pnpm test`.
- The design-choices section names team membership, `404`, and `updatedAt`.

**Done when**

- `pnpm test` passes with no skipped tests.
- A clean database can be migrated, seeded, and queried with the README's commands.

**Commit:** `document how to run the service and what was cut`

## With more time

This is the source for the README section. It stays inside the model above.

**Change**

- Keep the `409` check, and add stored revisions when an edit needs history or restore.
- Keep bearer tokens until there is a browser. Cookies arrive with that client.

**Add**

- Pending invites for an email that does not have an account yet.
- A way for the owner to leave once another owner exists.
- A reader role that cannot edit notes.
- Cursor pagination.
- Postgres full-text search over title and body.
- An audit row for membership changes and note deletes.
- Soft delete.
- Password reset.
- An OpenAPI document generated from the Zod schemas.

**Stop**

- Treating `ILIKE` on the title as search once full-text search exists.
- Adding a second permission path beside team membership. Per-note sharing, public links, realtime editing, and file uploads stay out while workspace membership is the product.

## If the clock slips

Cut in this order: title search, then the seed's second-run assertion, then curl examples beyond login and one 404. Do not cut the cross-team 404 tests, password hashing, or the member and owner rules to make room for search.
