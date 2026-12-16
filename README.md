# Notes API

A REST API for managing notes within small teams.

When someone signs up, they're automatically given a personal team. They can also create additional teams and invite other users who already have an account. Every note belongs to a team, and only members of that team can access its notes.

The implementation plan is available in [docs/plan.md](docs/plan.md). This README covers how to run the application and test its functionality.

## Tech Stack

The project uses TypeScript and Node.js 22, with a single pnpm package (pnpm 10.17.1).

| Component          | Technology                              |
| ------------------ | --------------------------------------- |
| HTTP Framework     | Hono (port 8080)                        |
| Database           | PostgreSQL 16                           |
| Migrations         | Drizzle ORM                             |
| Validation         | Zod                                     |
| Password Hashing   | Node.js `scrypt`                        |
| Authentication     | Bearer tokens, stored as SHA-256 hashes |
| Session Expiration | 30 days                                 |
| Testing            | Vitest with PostgreSQL                  |

## Getting Started

### Requirements

You'll need:

- Node.js 22 or newer
- pnpm 10.17.1
- Docker

Docker Compose starts PostgreSQL on port `5432`. Make sure that port isn't already in use.

### Setup

Run the following commands from the project root:

```bash
docker compose up -d
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

The API will be available at `http://localhost:8080`.

If that port is already in use, start the server with `PORT=18080 pnpm dev` and use `18080` in the examples below. A plain `404 Not Found` from `8080`, with no JSON body, means another process is answering there. This API's missing routes return `{"error":{"code":"NOT_FOUND","message":"Not found."}}`.

You can verify that everything is running by visiting `GET /health`, which returns:

```json
{ "ok": true }
```

### Seed Data

The seed script creates two accounts and their associated teams and notes. It's safe to run multiple times.

| Email               | Password         | Teams                                  |
| ------------------- | ---------------- | -------------------------------------- |
| `ada@example.com`   | `password-ada`   | Personal team and owner of `Platform`  |
| `grace@example.com` | `password-grace` | Personal team and member of `Platform` |

The seed data also includes two notes:

- **Ada's notebook:** A private note belonging to Ada's personal team.
- **Platform notes:** A shared note belonging to the `Platform` team.

These accounts make it easy to test both personal and shared team access without having to create everything manually.

### Running Tests

Tests run against the `notes_test` PostgreSQL database created by Docker Compose.

Run the complete test suite with:

```bash
pnpm test
```

This runs every test file in the suite.

## API Reference

### Authentication

After signing up or logging in, include the returned token in the `Authorization` header for authenticated requests:

```http
Authorization: Bearer <token>
```

### Error Responses

All errors follow the same response structure:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Error message"
  }
}
```

The API uses the following status codes:

| Code           | HTTP Status | Description                                       |
| -------------- | ----------- | ------------------------------------------------- |
| `VALIDATION`   | 400         | Invalid request data                              |
| `UNAUTHORIZED` | 401         | Missing or invalid authentication                 |
| `FORBIDDEN`    | 403         | Authenticated user lacks permission               |
| `NOT_FOUND`    | 404         | Resource doesn't exist or isn't accessible        |
| `CONFLICT`     | 409         | Request conflicts with the current resource state |

### Endpoints

| Method   | Endpoint                             | Access        |
| -------- | ------------------------------------ | ------------- |
| `GET`    | `/health`                            | Public        |
| `POST`   | `/api/signup`                        | Public        |
| `POST`   | `/api/login`                         | Public        |
| `POST`   | `/api/logout`                        | Authenticated |
| `GET`    | `/api/me`                            | Authenticated |
| `POST`   | `/api/teams`                         | Authenticated |
| `GET`    | `/api/teams`                         | Authenticated |
| `GET`    | `/api/teams/:teamId`                 | Team member   |
| `POST`   | `/api/teams/:teamId/members`         | Team owner    |
| `DELETE` | `/api/teams/:teamId/members/:userId` | Team owner    |
| `POST`   | `/api/teams/:teamId/notes`           | Team member   |
| `GET`    | `/api/teams/:teamId/notes`           | Team member   |
| `GET`    | `/api/teams/:teamId/notes/:noteId`   | Team member   |
| `PATCH`  | `/api/teams/:teamId/notes/:noteId`   | Team member   |
| `DELETE` | `/api/teams/:teamId/notes/:noteId`   | Team member   |

### Notes Filtering and Pagination

`GET /api/teams/:teamId/notes` supports two query parameters:

- `limit`: Number of notes to return (1–100, defaults to 50).
- `q`: Filters notes by title.

The search uses `ILIKE` for case-insensitive matching. The `%` and `_` characters are treated literally rather than as SQL wildcards.

### Handling Concurrent Updates

Note updates use optimistic concurrency control through the `updatedAt` timestamp.

When updating a note, the client must include the timestamp from the version it last retrieved. If the note has changed since then, the API returns `409 Conflict` along with the current version of the note.

The existing note is left unchanged when a conflict occurs. This prevents one user's changes from silently overwriting another user's work.

## Example: Seeded teams and notes

After `pnpm db:seed`, log in as Ada and Grace. Ada owns `Platform` and her personal team. Grace is a member of `Platform` and owns her own personal team. `Ada's notebook` is on Ada's personal team. `Platform notes` is on `Platform`.

### 1. Log in

```bash
curl -s -X POST http://localhost:8080/api/login \
  -H 'content-type: application/json' \
  -d '{"email":"ada@example.com","password":"password-ada"}'

curl -s -X POST http://localhost:8080/api/login \
  -H 'content-type: application/json' \
  -d '{"email":"grace@example.com","password":"password-grace"}'
```

Copy `token` from each response into `$ADA_TOKEN` and `$GRACE_TOKEN`.

### 2. List each person's teams

Ada's list includes her personal team (`"personal": true`) and `Platform` (`"role": "owner"`). Grace's list includes her personal team and `Platform` (`"role": "member"`).

```bash
curl -s http://localhost:8080/api/teams \
  -H "authorization: Bearer $ADA_TOKEN"

curl -s http://localhost:8080/api/teams \
  -H "authorization: Bearer $GRACE_TOKEN"
```

Copy Ada's personal team id and the `Platform` team id from those responses.

### 3. Read the shared note

Both tokens can list notes on `Platform`. The title is `Platform notes`.

```bash
curl -s http://localhost:8080/api/teams/$PLATFORM_TEAM_ID/notes \
  -H "authorization: Bearer $ADA_TOKEN"

curl -s http://localhost:8080/api/teams/$PLATFORM_TEAM_ID/notes \
  -H "authorization: Bearer $GRACE_TOKEN"
```

### 4. Open Ada's personal note as Grace

List Ada's personal notes with her token, then request that note with Grace's token.

```bash
curl -s http://localhost:8080/api/teams/$ADA_PERSONAL_TEAM_ID/notes \
  -H "authorization: Bearer $ADA_TOKEN"

curl -s http://localhost:8080/api/teams/$ADA_PERSONAL_TEAM_ID/notes/$NOTE_ID \
  -H "authorization: Bearer $GRACE_TOKEN"
```

Grace's request returns:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Not found."
  }
}
```

The body does not include the title `Ada's notebook`.

## Design choices

There were three areas where I spent the most time evaluating the implementation and its tradeoffs.

### 1. Team Membership as the Access Control Model

All note access is determined by team membership. Every note belongs to exactly one team, and users must be members of that team to read or modify its notes.

When someone signs up, their personal team and owner membership are created in the same database transaction. Personal teams remain private to their owner.

For shared workspaces, users can create additional teams and add existing accounts as members. Both owners and members can create, update, and delete notes, while only the owner can manage team membership.

I chose this approach to keep permissions centralized rather than introducing separate access rules for individual notes.

Having multiple permission mechanisms, such as per-note sharing or public links, would make authorization more complicated and increase the chances of accidentally exposing data across teams.

### 2. Returning 404 for Resources Outside a User's Team

When a user requests a team, member list, or note they don't have access to, the API returns `404 Not Found`.

The response doesn't reveal the resource's name or any other identifying information. This means someone guessing resource IDs can't use the API to determine whether another team's data exists.

There is one distinction: if a user is already a member of a team but isn't its owner, attempting to add or remove members returns `403 Forbidden`.

At that point, the user already has access to the team, so returning a permission error is more useful than hiding the resource.

### 3. Optimistic Concurrency for Note Updates

Notes are stored as plain text strings. This keeps the data model simple while still allowing Markdown or other formatting to be supported in the future.

For updates, I implemented optimistic concurrency control using the `updatedAt` timestamp.

When a client retrieves a note, it receives the current timestamp. Any subsequent update must include that timestamp. If another user has modified the note in the meantime, the API returns `409 Conflict` along with the latest version.

This prevents silent overwrites without requiring real-time collaboration or database locking for every edit.

For the scope of this project, I felt this was a reasonable balance between protecting user data and keeping the implementation straightforward.

## With more time

Given more time, there are a few areas I would consider extending or refining.

### Changes to Existing Functionality

- **Note history:** Keep the existing concurrency checks and introduce stored revisions if users need to view or restore previous versions.
- **Browser authentication:** Continue using bearer tokens for the API. If a browser-based client is introduced, add secure cookie-based authentication where appropriate.

### Additional Features

- Pending invitations for email addresses that don't have an account yet.
- The ability to transfer ownership or leave a team once another owner exists.
- A read-only role for users who shouldn't be able to modify notes.
- Cursor-based pagination for larger teams.
- PostgreSQL full-text search across note titles and bodies.
- Audit records for membership changes and note deletions.
- Soft deletion for notes.
- Password reset functionality.
- An OpenAPI specification generated from the existing Zod schemas.

### Stop

I would avoid introducing additional permission mechanisms alongside team membership. Per-note sharing, public links, and other access paths would add complexity without being necessary for the current product requirements.

Similarly, once full-text search is implemented, I would replace the current title-only `ILIKE` filtering with PostgreSQL's full-text search capabilities.

Real-time collaboration and file uploads would also remain out of scope unless the product requirements called for them.

## Commit History

The Git history is included as part of the submission. Each implementation milestone has its own commit, starting with the health check and ending with this README.

This makes it easier to follow the development process and review the individual changes without having to work through the entire project diff at once.
