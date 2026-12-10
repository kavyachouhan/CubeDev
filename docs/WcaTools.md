# WCA Tools

Public, no-login competition toolkit at `/wca-tools`. This doc covers the
architecture, every tool's methodology and sources, the data pipeline, and how
to add a tool.

## Tools

| Tool | Route | Input | Data |
|---|---|---|---|
| Average & Target Calculator | `/wca-tools/average-calculator` | Attempts typed in | None (runs in the browser, works offline) |
| Kinch Rank | `/wca-tools/kinch?id=&scope=` | WCA ID | WCA API: person, records |
| Sum of Ranks | `/wca-tools/sum-of-ranks?id=&scope=&type=` | WCA ID | WCA API: person; unofficial WCA REST API: ranked counts |
| Competitor Comparison | `/wca-tools/compare?ids=&scope=&type=` | 2–4 WCA IDs | WCA API: persons, records |
| WCA Birthday | `/wca-tools/wca-birthday?id=` | WCA ID | WCA API: person, competitions |
| Record Streak | `/wca-tools/record-streak?id=` | WCA ID | WCA API: person, competitions, results |

Inputs live in the URL, so every result is shareable. `/wca-stats` (and its
old `?tab=` values) redirect permanently to these pages (`next.config.ts`).

## Architecture

```
lib/wca-tools/            pure: no React, no fetch, fully unit-tested
  types.ts                domain types (WCA export encoding throughout)
  registry.ts             the single source of tool metadata + methodology
  events.ts               tool event sets (from lib/cubing/events.ts) and Kinch modes
  result-format.ts        decode/format WCA values (centiseconds, FMC, MBLD)
  scope.ts                world/continent/country: records, ranks, dataset keys
  normalize.ts            untrusted upstream JSON → domain types
  average.ts kinch.ts sum-of-ranks.ts compare.ts wca-age.ts record-streak.ts
  csv.ts                  CSV export with formula-injection escaping
  client.ts               browser fetchers for the BFF + error descriptions
  server/                 server-only
    service.ts            fetch → normalize → cache, per data type
    upstream.ts           JSON fetch: timeout, request coalescing, concurrency cap
    ttl-cache.ts          bounded LRU/TTL cache
    respond.ts            error shape, rate limits, Cache-Control

app/api/wca-tools/        BFF routes (public, rate-limited)
app/wca-tools/            landing page + [tool] route (static params from the registry)
components/wca-tools/     ToolShell (PageHeader + methodology), MethodologyCard,
                          WcaIdForm, ToolFilter (SelectMenu sheet on phones,
                          SegmentedControl from sm), ScopeControl, ResultHeader
                          (person + ShareMenu with CSV), ResultsList (table from
                          md, stacked rows below), ToolStatus,
                          tool-components.tsx (slug → lazily loaded tool), tools/*
lib/hooks/                useWcaToolQuery (load/abort/retry), useToolSearchParams
```

The tools never call the WCA directly. The browser calls `/api/wca-tools/*`,
which validates input, rate-limits per IP, fetches upstream, normalizes and
trims the payload (no upstream fields leak through), and caches it.

### BFF routes

| Route | Upstream | Server cache | CDN cache | Rate limit |
|---|---|---|---|---|
| `GET /api/wca-tools/person/{wcaId}` | WCA `persons/{id}` | 1 h | `s-maxage=3600` | 60/min/IP (shared) |
| `GET /api/wca-tools/person/{wcaId}/competitions` | WCA `persons/{id}/competitions` | 6 h | `s-maxage=3600` | shared |
| `GET /api/wca-tools/person/{wcaId}/results` | WCA `persons/{id}/results` | 1 h | `s-maxage=3600` | shared |
| `GET /api/wca-tools/records` | WCA `records` | 1 h | `s-maxage=3600` | shared |
| `GET /api/wca-tools/rank-totals?scope=&type=` | unofficial `rank/{scope}/{type}/{event}.json` × ~17 | 24 h (5 min if partial) | `s-maxage=86400` (300 if partial) | 20/min/IP |

Errors are always `{ "error": { "code", "message" } }`, with codes
`invalid_input` (400), `not_found` (404), `rate_limited` (429, `Retry-After`),
`upstream_error` (502). Upstream requests are capped at 8 in flight, time out
after 12 s, and identical concurrent requests share one fetch.

`scope` is validated against a whitelist: `world`, `continent:<slug>` with
slug in `africa|asia|europe|north-america|oceania|south-america`, or
`country:<ISO2>`.

## Data sources

- **Official WCA API v0** (`https://www.worldcubeassociation.org/api/v0`):
  personal records with world/continent/country ranks, records by region,
  a person's competitions (with dates) and results.
- **Unofficial WCA REST API** (`robiningelbrecht/wca-rest-api`, `v1` branch):
  static JSON rebuilt daily from the official WCA export. Only the `total`
  field of each rank file is used: the number of people ranked in that event
  and scope. A missing file (404) means nobody is ranked: count 0.
- **Value encoding** (WCA export README,
  https://www.worldcubeassociation.org/export/results): -1 DNF, -2 DNS,
  0 no result; times in centiseconds; FMC single = moves, FMC average =
  100 × mean; MBLD `0DDTTTTTMM` (difference = 99 − DD, TTTTT seconds,
  99999 unknown, MM missed), legacy `1SSAATTTTT`.

## Methodology

Each tool's methodology is also shown on its page, from `registry.ts`.

### Average & Target Calculator

WCA Regulations article 9f
(https://www.worldcubeassociation.org/regulations/):

- 9f1/9f2: attempts under 10 minutes are truncated to hundredths, attempts of
  10 minutes or more to whole seconds. Averages/means under 10 minutes are
  rounded to the nearest hundredth, over 10 minutes to the nearest second
  (X.50 → X+1). Implemented with integer arithmetic (`roundedMean`).
- 9f8/9f9: Ao5 drops best and worst; one DNF/DNS may count as the worst; two
  or more make the average DNF.
- 9f10/9f11: Mo3, any DNF/DNS makes the mean DNF.
- 9f7: best-of formats, DNF/DNS worst.
- FMC means are 100 × mean, rounded (as in the export). FMC solutions are
  limited to 80 moves.
- Target: binary search over every integer value of the last attempt using the
  real rounding function (results never improve as the attempt gets slower),
  so the answer is exact. "Under the target" is strict.
- Cutoff: met by a result strictly under the cutoff ("< X" on the WCA website)
  within the cutoff attempts.

### Kinch Rank

KinchRanks by kinch2002
(https://www.speedsolving.com/threads/all-round-rankings-kinchranks.53353/),
as implemented in cubingapp (`tanstack/src/utils/kinch.ts`,
https://github.com/spencerchubb/cubingapp):

- Per event `100 × record / PR`, record = best in the chosen scope.
- Average events: average only (no average → 0).
- `333bf`, `444bf`, `555bf`, `333fm`: max(single score, average score).
- `333mbf`: `points + (1 − seconds/3600)` as a ratio to the record's value;
  unknown time counts as 0 seconds.
- Overall: mean over today's official events, missing → 0. Scores clamped to
  100 (records and person data can briefly disagree after a new record). No
  record in scope with a personal result → 100.

### Sum of Ranks

cubingapp (`tanstack/src/routes/sum-of-ranks.tsx`): sum of the chosen-scope
rank in every official event ranked by the chosen type (`333mbf` has no
average ranking); an unranked event adds the number of people ranked in it in
that scope (cubingapp uses the count, not count + 1). If counts can't be
loaded, the tool shows the partial sum and names the missing events.

### Competitor Comparison

Lower WCA values are better for every event, including the MBLD encoding
("a smaller decimal value means a better result", export README). Event wins
count outright leads where at least two competitors have a result. Kinch uses
world records.

### WCA Birthday

The earliest `start_date` among the person's competitions (future ones
ignored). WCA age is whole calendar years; a 29 February start has its
anniversary on 28 February in non-leap years. Today's date is the viewer's
local date.

### Record Streak

cubingapp (`tanstack/src/routes/record-streak.tsx`): competitions ordered by
start date (then end date, id); a competition continues the streak when any
single or average equals or beats the best before that competition ("set or
tied"); the first successful result in an event counts; DNF, DNS and empty
results never count. Comparing each competition's best with the prior best is
equivalent to replaying rounds in order.

## Adding a tool

1. Add an entry to `TOOLS` in `lib/wca-tools/registry.ts` (slug, a
   one-sentence description, a 3–6 word tagline, icon, data sources,
   methodology with sources).
2. Put the calculation in `lib/wca-tools/<tool>.ts` and test it in
   `tests/unit/wca-tools/`. Cite the source of every formula.
3. Build `components/wca-tools/tools/<Tool>.tsx` from the shared components:
   a form `Card` with `WcaIdForm`, then one result `Card` with `ResultHeader`,
   `ToolFilter`/`ScopeControl`, `StatTile size="sm" mobileLayout="row"` and
   `ResultsList`; `ToolLoading`/`ToolError` for the other states. Never a
   native select or a table that squeezes on phones. Default-export it.
4. Map the slug in `components/wca-tools/tool-components.tsx`.

The route, metadata, landing card, sitemap entry and methodology card follow
from the registry. `tests/unit/wca-tools/registry-and-helpers.test.ts` fails
if a tool has no component or no sources. If the tool needs new upstream data,
add a `service.ts` loader, a normalizer with tests, and a BFF route with
validation, a rate limit and cache headers.

## Limitations

- No leaderboard position for Kinch or Sum of Ranks: that needs the whole WCA
  dataset (a future phase could import the export).
- Sum of Ranks penalties come from a daily rebuild of the WCA export and can
  lag official ranks by up to a day.
- Rate limits and the server cache are per serverless instance (same as
  `lib/rate-limit.ts` elsewhere); the CDN cache absorbs most repeat traffic.
