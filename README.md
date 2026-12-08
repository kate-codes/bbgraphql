# BGG GraphQL API

A GraphQL API that wraps BoardGameGeek's XML API (`boardgamegeek.com/xmlapi2`), exposing
game details, search, user profiles, collections, and play logs as a typed GraphQL
schema instead of raw XML.

## Requirements

- Node.js 22+
- A BoardGameGeek account with a registered application and Bearer token (BGG requires
  this for every `xmlapi2` request, even for public data) — see **Application setup**
  below.

## Application setup

BGG's XML API requires a registered application and a Bearer token; it no longer accepts
anonymous or logged-in-browser-session requests.

1. Go to [boardgamegeek.com/applications](https://boardgamegeek.com/applications) and
   create an application. This may require BGG's approval before you can proceed.
2. Once approved, generate a **Token** for that application from the same page.
3. Put it in `.env` as `BGG_API_TOKEN` (see **Setup** below).

The token is a static credential — there's no login/logout flow on our side, just this
one value attached to every request.

## Setup

```sh
npm install
cp .env.example .env
```

Edit `.env`:

```sh
PORT=4000
BGG_USER_AGENT=bgg-graphql/0.1 (contact: you@example.com)

# Required: from the Application setup steps above. Never commit the real .env file.
BGG_API_TOKEN=
```

## Running

```sh
npm run dev     # tsx watch src/index.ts
npm run build   # tsc + copies src/schema into dist/
npm start       # node dist/index.js
```

On startup the server checks `BGG_API_TOKEN` is set (failing fast with a clear error if
not), then listens on `http://localhost:4000/` with Apollo Sandbox for exploring the
schema interactively.

## GraphQL schema

| Query | Description |
|---|---|
| `thing(id: Int!)` | A single boardgame/expansion/accessory by BGG id |
| `things(ids: [Int!]!)` | Multiple things by id in one upstream request |
| `search(query: String!, type: ThingType, exact: Boolean)` | Search BGG by name |
| `user(name: String!)` | A BGG user's public profile |
| `collection(username: String!, filters: CollectionFilters)` | A user's collection, optionally filtered (owned/wishlist/played/rated/subtype) |
| `plays(username: String!, page: Int)` | A user's logged plays, paginated (100/page) |

Full type definitions are in [`src/schema/schema.graphql`](src/schema/schema.graphql).

## Authentication

Every `xmlapi2` request carries `Authorization: Bearer ${BGG_API_TOKEN}`
(`src/bgg/auth.ts`), attached in `src/bgg/client.ts` alongside the `User-Agent` header.
That's the entire mechanism — a static token, no login/logout/session lifecycle to
manage. A `401` means the token is missing, invalid, or revoked; it's surfaced
immediately rather than retried, since retrying a bad static credential doesn't help.

## Rate limiting and request pacing

Every outgoing call to the XML API goes through a shared politeness layer in
[`src/bgg/pacing.ts`](src/bgg/pacing.ts), with **two interchangeable pacing paths**:

- **Sequential (default)** — `paced()`. Fully serialized, one request at a time, with a
  randomized human-browsing-ish delay between each: a 1–3s base delay redrawn on every
  call, plus a separate jitter spread (30–60%) that drifts on its own slower 15s clock.
  Two independent layers of randomness, not one combined roll.
- **Parallel (opt-in)** — `pacedParallel()` / `createParallelPacer(maxConcurrent)`. Real
  concurrency (default 3 in flight at once), with a flat, non-randomized 200ms delay
  between dispatch starts instead of the human-offset timing.

Both paths share the same exponential backoff (`backoffDelayMs()`): on `429`/`5xx`/network
errors, retries wait `1s → 2s → 4s → 8s → 16s` (jittered, capped at 20s), up to 5 attempts.
A `401` is not retried at all — see **Authentication** above.

**Every GraphQL query can choose either path**, per request, via a header:

```
X-BGG-Fetch-Mode: parallel   # opt into the faster, non-human-paced path
```

Omit the header (or send anything else) and the request uses the default sequential path.
This is request-scoped, not per-field: all resolvers touched by one GraphQL request share
whichever mode that request's header specified (wired via `src/context.ts` into every
resolver's `context.fetchMode`, then into `bggRequest(..., { mode })` in `src/bgg/client.ts`).

## Project structure

```
src/
  index.ts               # entrypoint: schema load, context, server start
  context.ts              # per-request GraphQLContext (fetchMode from request header)
  cache.ts                # in-memory TTL cache for parsed BGG responses
  schema/schema.graphql    # full SDL
  resolvers/               # one file per Query field, merged in resolvers/index.ts
  bgg/
    client.ts              # bggRequest(): fetch, retry/backoff, 202-polling, XML parse, errors
    auth.ts                 # reads BGG_API_TOKEN, builds the Authorization header
    pacing.ts                # paced() / pacedParallel() + shared backoff helpers
    mappers/                 # raw BGG XML JSON -> GraphQL-shaped objects, one per domain
```
