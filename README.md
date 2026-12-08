# BGG GraphQL API

A GraphQL API that wraps BoardGameGeek's XML API (`boardgamegeek.com/xmlapi2`), exposing
game details, search, user profiles, collections, and play logs as a typed GraphQL
schema instead of raw XML.

## Requirements

- Node.js 22+
- A BoardGameGeek account (BGG now requires an authenticated session for `xmlapi2`, even
  for public data)

## Setup

```sh
npm install
cp .env.example .env
```

Edit `.env`:

```sh
PORT=4000
BGG_USER_AGENT=bgg-graphql/0.1 (contact: you@example.com)

# Optional: set these to skip the interactive login prompt on startup.
# Leave unset to be prompted instead. Never commit the real .env file.
BGG_USERNAME=
BGG_PASSWORD="your password"   # quote it if it contains #, $, spaces, etc.
```

## Running

```sh
npm run dev     # tsx watch src/index.ts
npm run build   # tsc + copies src/schema into dist/
npm start       # node dist/index.js
```

On startup the server authenticates with BGG (see **Authentication** below), then listens
on `http://localhost:4000/` with Apollo Sandbox for exploring the schema interactively.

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

BGG's XML API now rejects anonymous requests with `401`, so the server logs in through
BGG's web login endpoint and reuses the resulting session cookie (`src/bgg/session.ts`).

- **Credentials** come from `BGG_USERNAME`/`BGG_PASSWORD` in `.env` if set, otherwise
  you're prompted interactively (password input masked) on startup.
- **Session caching**: the cookie is cached to a local, gitignored `.bgg-session.json` so
  restarts don't require logging in again every time.
- **Validity check, not blind trust**: on startup, a cached session is probed with one
  cheap request before being reused. If it's still good, the server skips login entirely;
  if it's stale or missing, it logs in once.
- **Login once, logout once**: `logout()` only runs if *this* process actually performed
  a fresh login. A session that was reused because it was still valid is left alone, so
  the next run can reuse it too, instead of every start/stop cycle costing BGG a round
  trip. Logout happens on `SIGINT`/`SIGTERM` (Ctrl+C).

Both the login and logout endpoints/payloads are best-effort implementations (BGG doesn't
document this flow for third-party use) — `src/bgg/session.ts` is the first place to
check if authentication ever stops working.

## Rate limiting and request pacing

Every outgoing call to BGG (login, logout, the session probe, and all XML API requests)
goes through a shared politeness layer in [`src/bgg/pacing.ts`](src/bgg/pacing.ts), with
**two interchangeable pacing paths**:

- **Sequential (default)** — `paced()`. Fully serialized, one request at a time, with a
  randomized human-browsing-ish delay between each: a 1–3s base delay redrawn on every
  call, plus a separate jitter spread (30–60%) that drifts on its own slower 15s clock.
  Two independent layers of randomness, not one combined roll.
- **Parallel (opt-in)** — `pacedParallel()` / `createParallelPacer(maxConcurrent)`. Real
  concurrency (default 3 in flight at once), with a flat, non-randomized 200ms delay
  between dispatch starts instead of the human-offset timing.

Both paths share the same exponential backoff (`backoffDelayMs()`): on `429`/`5xx`/network
errors, retries wait `1s → 2s → 4s → 8s → 16s` (jittered, capped at 20s), up to 5 attempts.
A `401` is treated as a session problem, not a pacing problem — it invalidates the cached
session and fails immediately rather than retrying inline.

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
    session.ts              # login/logout/session-cache/validity-probe
    pacing.ts                # paced() / pacedParallel() + shared backoff helpers
    mappers/                 # raw BGG XML JSON -> GraphQL-shaped objects, one per domain
```
