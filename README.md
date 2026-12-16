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

The API will be available at:

`http://localhost:8080`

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

## Example: Creating and Sharing a Team

The following example walks through signing up a new user, creating a team, and adding an existing user as a member.

### 1. Create a new account

```bash
curl -
```
