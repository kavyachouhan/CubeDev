# CubeDev — Architecture

> How the system is wired, so you know where code goes.
> Last verified against commit `ed01603`.

Related: [PRD.md](./PRD.md) · [Rules.md](./Rules.md) · [Design.md](./Design.md) · [OfflinePWA.md](./OfflinePWA.md) · [WcaTools.md](./WcaTools.md)

---

## 1. Stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | **Next.js 16** App Router, Turbopack for dev **and** build | No `pages/` directory |
| UI | React 19 | |
| Language | TypeScript 5, `strict: true` | Path alias `@/* → ./*` |
| Styling | **Tailwind CSS v4** via PostCSS | **No `tailwind.config` file exists.** Tokens are CSS custom properties in [app/globals.css](../app/globals.css) — see [Design.md](./Design.md) |
| Database & backend | **Convex 1.27** | Queries, mutations, actions, crons. The only persistence layer |
| Auth | **WCA OAuth 2.0** + httpOnly session JWT; Convex `customJwt` ES256 via `setAuth` | No Clerk / NextAuth. See §5 |
| Cubing | `cubing` (cubing.js) 0.58 | Scramble generation and twisty player |
| 3D | `three`, `@react-three/fiber`, `@react-three/drei` | |
| Animation | `framer-motion` | |
| Icons | `lucide-react` | The only icon system |
| Charts | `recharts` **and** `chart.js` + `react-chartjs-2` | Two libraries — see debt note in [Rules.md](./Rules.md) |
| File storage | `appwrite` | Avatars and uploads, [lib/appwrite-storage.ts](../lib/appwrite-storage.ts) |
| Push & PWA | `web-push` + service worker at `/sw.js` ([app/sw.js/route.ts](../app/sw.js/route.ts), source [lib/pwa/service-worker.js](../lib/pwa/service-worker.js)) | VAPID; the same worker caches the app shell for offline use. See §8.1 |
| JWT | `jose` | Signs the session cookie, the Convex token and the Cubie backend token |
| Email | `nodemailer` | Contact form replies |
| Analytics | `@vercel/analytics` | |

`package.json` scripts are **`dev`, `build`, `start` only** — there is no `lint`, `test`, or `typecheck` script and no test framework installed.

> The `Technology Stack` section in [README.md](../README.md) says "Next.js 14". That is stale; this document is the source of truth.

## 2. Folder map

| Path | Contents |
|---|---|
| [app/](../app/) | Routes, layouts, and API route handlers |
| [components/](../components/) | All React components, grouped by domain |
| [convex/](../convex/) | Schema, queries, mutations, actions, crons, seeds |
| [lib/](../lib/) | Framework-agnostic utilities + theme context |
| [public/](../public/) | Logos (one per color scheme), PWA icons (`icons/`, from [scripts/generate-pwa-icons.mjs](../scripts/generate-pwa-icons.mjs)), cube icons, sounds |
| [scripts/](../scripts/) | `generate-pwa-icons.mjs` — regenerates the PWA icons after a logo change |
| `cubie_backend/` | Separate Python FastAPI service. **Out of scope for this repo's frontend work** — see §7 |
| `certificates/` | Local HTTPS certs for WCA OAuth in development |

**There is no top-level `hooks/` or `types/` directory.** Hooks live in [components/timer/hooks/](../components/timer/hooks/) and [lib/hooks/](../lib/hooks/); types are colocated with the code that owns them.

### `components/` domains

`timer/`, `stats/`, `algorithm/`, `coach/` (+ `coach/progress/`), `competition/`, `challenges/`, `cubie/`, `profile/`, `settings/`, `faq/`, `feedback/`, `admin/` (+ `admin/algorithms/modals/`), `home/`, `ui/`.

`components/ui/` holds only two primitives (`ActionBottomSheet`, `ShareBottomSheet`) — **this is not shadcn/ui**. Most shared visual primitives are CSS classes in `globals.css`, not components. See [Design.md](./Design.md).

Most domain folders expose an `index.ts` barrel. Import through the barrel.

## 3. Routing

- **No route groups.** Grouping is by plain path segment.
- Every authenticated product surface lives under **`/cube-lab/*`**. [next.config.ts](../next.config.ts) contains 10 permanent redirects from legacy flat routes (`/timer`, `/stats`, `/coach`, `/challenges`, …) into `/cube-lab/*`. **New authed routes must go under `/cube-lab`.**
- Convention per route:
  - `layout.tsx` — a **server** component that exports `metadata` and returns `children`. Nothing else.
  - `page.tsx` — `"use client"`, composes feature components. Thin.

Example ([app/cube-lab/timer/page.tsx](../app/cube-lab/timer/page.tsx)):

```tsx
<ProtectedRoute>
  <CubeLabLayout activeSection="timer" isTimerFocusMode={isTimerFocusMode}>
    <CubeLabTimer onTimerFocusChange={setIsTimerFocusMode} />
  </CubeLabLayout>
</ProtectedRoute>
```

`next.config.ts` also configures WCA image remote patterns and custom webpack `splitChunks` isolating `cubing/twisty` and `cubing/scramble` into their own chunks — cubing.js is large, so keep its imports out of shared modules.

## 4. Render & data flow

Provider nesting in [app/layout.tsx](../app/layout.tsx):

```
ConvexClientProvider → UserProvider → ThemeProviderWrapper → FeedbackProvider → {children}
```

A typical request:

1. `page.tsx` (client) renders `ProtectedRoute`, which reads the session from `UserProvider`.
2. Unauthenticated → a WCA sign-in prompt. Authenticated → `CubeLabLayout` (sidebar shell) wraps the feature component.
3. The feature component calls `useQuery` / `useMutation` from `convex/react` with `api` from `@/convex/_generated/api`.
4. Convex live queries push updates; no manual refetching or cache invalidation.

**Data fetching is client-side.** Server components are effectively only the metadata `layout.tsx` files and static marketing pages. There are no server-side Convex reads outside API route handlers.

The conditional-args idiom is used throughout — pass `"skip"` instead of args to defer a query:

```ts
const data = useQuery(
  api.users.getUserById,
  user?.convexId ? { id: user.convexId } : "skip"
);
```

`undefined` means *loading*; `null` or `[]` means *loaded and empty*. Treat them differently.

## 5. Authentication

Page gating is client-side ([proxy.ts](../proxy.ts) only adds a request ID). Data is protected in the Convex functions; see the end of this section.

1. **Redirect out.** Sign-in links go to `/api/auth/wca/start`, which puts a random `state` and the page to return to in short-lived httpOnly cookies, then redirects to the WCA authorize URL from [lib/wca-config.ts](../lib/wca-config.ts) (`scope: "public email"`).
2. **Callback.** [app/auth/wca/callback/page.tsx](../app/auth/wca/callback/page.tsx) — a client page. Strips `code` from the URL via `history.replaceState`, dedupes replays with a `sessionStorage` key, POSTs the code onward.
3. **Server exchange.** [app/api/auth/wca/token/route.ts](../app/api/auth/wca/token/route.ts) checks `state` against the cookie, exchanges the code using `WCA_CLIENT_ID` / `WCA_CLIENT_SECRET`, fetches the WCA profile, and upserts into Convex via `ConvexHttpClient` (`api.users.upsertUser`). It sets two httpOnly cookies ([lib/session.ts](../lib/session.ts)): the session (7 days) and the WCA access token (2 hours).
4. **Display copy.** The callback writes the user's basic details (name, IDs, country, avatar, email; no tokens) to `localStorage["wca_user"]`, so the app can open at once and offline, then redirects to the page the user came from.
5. **Session source of truth** is the session cookie. [components/UserProvider.tsx](../components/UserProvider.tsx) shows the display copy on mount, then confirms it with `/api/auth/session` ([lib/session-check.ts](../lib/session-check.ts)) and merges live Convex data over it. Only a 401 counts as signed out. `useUser()` is the app-wide hook. Signing out clears the cookies and the copy; offline, it is finished on the next visit.
6. **Gating.** [components/ProtectedRoute.tsx](../components/ProtectedRoute.tsx) for user pages; [components/admin/AdminProtectedRoute.tsx](../components/admin/AdminProtectedRoute.tsx) + `POST /api/admin/verify` (email checked against the comma-separated `ADMIN_EMAIL` env allowlist) for admin.
7. **Convex identity.** [components/ConvexClientProvider.tsx](../components/ConvexClientProvider.tsx) uses `ConvexProviderWithAuth`. It gets a 1-hour ES256 token from `/api/auth/convex-token`, which issues one only for a valid session cookie. Convex verifies the token against [convex/auth.config.ts](../convex/auth.config.ts), so functions read the signed-in user from `ctx.auth`.

**Authorization happens in the Convex functions**, not in the page gating above, which only decides what to show. The helpers are in [convex/auth.ts](../convex/auth.ts):

- `requireUser` needs a signed-in user; `requireMatchingUser` also checks that a `userId` argument is theirs. Many functions still take that argument, but it is never trusted on its own.
- Admin functions are built with the wrappers in [convex/adminAuth.ts](../convex/adminAuth.ts), which check for an admin before the handler runs.
- `upsertUser`, called by the sign-in route, needs a secret that only the server has.

The session and WCA access tokens are in httpOnly cookies, which page scripts cannot read. They are never stored in `localStorage`.

A function that takes the ID of someone's record (a plan, a journal entry, a session) loads it and compares its `userId` with the signed-in user before doing anything, like `requireOwnPlan` in [convex/coach.ts](../convex/coach.ts). See [Rules.md](./Rules.md) §11.

## 6. Convex backend

### Modules

| File | Responsibility |
|---|---|
| [convex/schema.ts](../convex/schema.ts) | All 38 table definitions and their indexes |
| [convex/users.ts](../convex/users.ts) | Login upsert, user lookup, settings, account deletion — **plus all timer data**: sessions, solves, batch import, stats, heatmap |
| [convex/solveSync.ts](../convex/solveSync.ts) | `pushSolveOps`: applies the timer's offline outbox (create / update / delete solves) idempotently, keyed by `clientSolveId`. §8.1 |
| [convex/trainer.ts](../convex/trainer.ts) | Algorithm Trainer writes: learning, reviews (idempotent, undoable), Already Known, limits and focus |
| [convex/trainerViews.ts](../convex/trainerViews.ts) | Algorithm Trainer reads: Today, Library, set/case pages, practice queues, Progress, review notifications |
| [convex/trainerModel.ts](../convex/trainerModel.ts) | Shared trainer helpers (not Convex functions) |
| [convex/algorithms.ts](../convex/algorithms.ts) | Custom algorithm sets |
| [convex/adminAlgorithms.ts](../convex/adminAlgorithms.ts) | Admin algorithm console: learning analytics, catalogue editing, export and batched import. A case's recommended algorithm is the source of truth for its moves |
| [convex/helpContent/](../convex/helpContent/) | Help Center article text shared by the seed and [convex/helpMigrations.ts](../convex/helpMigrations.ts), which updates a live Help Center |
| [convex/coach.ts](../convex/coach.ts) | Coach profiles, goals + history, weekly plan generation, journal, progress snapshots |
| [convex/challengeRooms.ts](../convex/challengeRooms.ts) | Room lifecycle, join, solve submission, ranking, expiry processing |
| [convex/challengeStats.ts](../convex/challengeStats.ts) | Per-user challenge aggregates |
| [convex/competitionSimulations.ts](../convex/competitionSimulations.ts) | Simulation lifecycle and per-round results |
| [convex/notifications.ts](../convex/notifications.ts) | The signed-in user's notification settings and bell inbox |
| [convex/notificationDispatch.ts](../convex/notificationDispatch.ts) | The one job behind automated notifications, recovery of interrupted deliveries, cleanup. See "Notifications" below |
| [convex/notificationSources.ts](../convex/notificationSources.ts) | What can go into an automated notification. A new feature adds an entry here |
| [convex/notificationDelivery.ts](../convex/notificationDelivery.ts) | Claims notifications, records results per device, schedules retries |
| [convex/notificationModel.ts](../convex/notificationModel.ts) | Shared helpers: settings, schedule, creating a notification once (not Convex functions) |
| [convex/adminBroadcasts.ts](../convex/adminBroadcasts.ts) | Admin announcements: drafts, scheduling, audiences, sending, cancelling |
| [convex/pushNotifications.ts](../convex/pushNotifications.ts) | The devices that receive push |
| [convex/pushNodeActions.ts](../convex/pushNodeActions.ts) | Node-runtime action that calls `web-push`. Makes no decisions |
| [convex/faq.ts](../convex/faq.ts) | Help-center reads + admin CRUD |
| [convex/featureLabels.ts](../convex/featureLabels.ts) | Server-driven "New" / "Beta" ribbons |
| [convex/contactMessages.ts](../convex/contactMessages.ts), [convex/feedbackResponses.ts](../convex/feedbackResponses.ts) | Contact inbox, in-app feedback surveys |
| [convex/identifierResolver.ts](../convex/identifierResolver.ts) | Shared helper (not a Convex function): WCA vs CubeDev ID resolution incl. aliases |
| `convex/admin*.ts` | Admin-only reads and mutations, one module per console |
| [convex/seedFAQ.ts](../convex/seedFAQ.ts) | One-shot Help Center seed with an embedded dataset. Do not edit casually |
| [data/catalog/](../data/catalog/) | The algorithm catalogue: one reviewed file per set, imported from Admin → Algorithms → Import. The source of truth for sets, cases and algorithms |

### Tables by domain

| Domain | Tables |
|---|---|
| Identity | `users`, `userIdentifierAliases` |
| Timer | `sessions`, `solves`, `userEventStats` |
| Challenges | `challengeRooms`, `roomParticipants`, `roomSolves` |
| Algorithm trainer | `algorithmSets`, `algorithmCases`, `algorithms`, `userAlgorithmProgress`, `algorithmReviews`, `algorithmDailyStats`, `algorithmTrainerSettings`, `customAlgorithmSets`, `algorithmPracticeSessions` |
| Coach | `coachProfiles`, `coachTrainingPlans`, `coachJournalEntries`, `coachProgressSnapshots`, `coachGoalHistory` |
| Competitions | `competitionSimulations`, `competitionSimulationResults` |
| Notifications | `notificationPreferences`, `notifications`, `notificationBroadcasts`, `pushSubscriptions`, `pushNotificationLog`, `reminderRunMetrics` |
| Content & ops | `faqCategories`, `faqArticles`, `contactMessages`, `feedbackResponses`, `featureLabels` |

Nearly every table carries a `by_user` index plus composite indexes matching its exact access patterns. Follow that: add an index rather than filtering in JS.

### Algorithm Trainer scheduling

All scheduling goes through `applyReview` in [lib/algorithms/srs.ts](../lib/algorithms/srs.ts): the FSRS-5 memory model plus motor-learning rules, pure and deterministic, shared by the server and the practice screen. Nothing else may write a due date from a review.

- **States:** New → Learning (two recalls in the session, one on a later day) → Reviewing → Mastered. Mastered stays scheduled; forgetting returns an algorithm to Learning.
- **Due is by local day.** The client sends its `TrainerDay`; mutations reject one that isn't today.
- **Extra practice** on something not due only changes the schedule when it is forgotten.
- **One progress row per algorithm**, whether it is a catalogue case or written by the user, so every set shares progress.
- `algorithmReviews` keeps the state each answer replaced, for undo. `algorithmDailyStats` is updated in the same transaction and backs limits, streaks and the heatmap.
- Rows from before FSRS are converted on read; [convex/trainerMigrations.ts](../convex/trainerMigrations.ts) stores the result.

### Crons — [convex/crons.ts](../convex/crons.ts)

| Job | Interval |
|---|---|
| Process expired challenge rooms | 60 min |
| Recompute challenge stats | 6 h |
| Automated notifications (`dispatchDue`) | 5 min |
| Notification cleanup | 24 h |

### Notifications

Every notification, from any feature, goes through the same path. Don't send push or start a cron for one anywhere else.

```
dispatchDue (5 min) → users whose nextRunAt has passed → sources → one composed message ─┐
admin broadcast → start → fanOut (pages of users) ───────────────────────────────────────┴→ notifications row → deliver → record
```

- **One time per user.** `notificationPreferences` holds the time, zone and category switches, and `nextRunAt`: the next instant the user is due. The sweep reads only rows that are due. `nextRunAt` is unset without an active device.
- **At most two a day.** A daily message at the user's time combines everything that applies. A streak alert follows at 20:00, or joins the daily message when that is at 17:00 or later. When nothing applies, nothing is sent.
- **Once only.** `createNotification` looks up `dedupeKey` and inserts in one transaction. Automated keys use the local date (`daily:2027-01-02`), so changing the time or zone can't repeat one.
- **Delivery.** `claim` moves a row from `queued` to `sending` before anything is sent. Only devices that failed temporarily are retried (1, 5 and 30 minutes), with the same tag and topic so a copy replaces the first. Nothing is delivered after `expiresAt`.
- **Adding a feature:** add its kind and category in [lib/notifications/types.ts](../lib/notifications/types.ts), its words in [content.ts](../lib/notifications/content.ts), and a source in `notificationSources.ts`.
- **On the device:** [NotificationSync](../components/notifications/NotificationSync.tsx) keeps the zone and subscription current; it never notifies. A push link carries `?nid=`, which [NotificationClickTracker](../components/notifications/NotificationClickTracker.tsx) records and removes.
- **Moving old data.** Settings used to be columns on `users`. A deployment that still has them rejects the current schema until [convex/notificationMigrations.ts](../convex/notificationMigrations.ts) has run; the steps are at the top of that file.

## 7. External services

| Service | Boundary |
|---|---|
| **WCA** | OAuth 2.0 for identity; REST API for profiles, records, and competitions. Avatars proxied through `next/image` remote patterns |
| **Cubie backend** | A separate Python FastAPI + LangChain agentic RAG service in `cubie_backend/`. The frontend mints a `jose` JWT via [app/api/auth/token/route.ts](../app/api/auth/token/route.ts) (audience `cubie-backend`, 24 h) and proxies chat through `app/api/cubie/chat/*` to `NEXT_PUBLIC_CUBIE_BACKEND_URL`. **Documented here as a boundary only — its internals are out of scope for this doc set and have their own Markdown docs in that directory** |
| **Appwrite** | File/avatar storage, [lib/appwrite-storage.ts](../lib/appwrite-storage.ts) |
| **Web Push / VAPID** | Browser push via the service worker at `/sw.js`, sent from Convex Node actions |
| **SMTP (nodemailer)** | Contact-form replies from `/api/contact/reply` |
| **Vercel** | Hosting and analytics |

### API route handlers — [app/api/](../app/api/)

`auth/wca/token` (OAuth exchange) · `auth/token` (Cubie JWT) · `admin/verify` (allowlist check) · `cubie/chat` + `cubie/chat/session[/[sessionId]]` (proxy) · `competition/upcoming` (WCA competitions) · `contact` + `contact/reply` · `room/validate`.

All follow the same shape: validate inputs, early `400`, work in a `try`, `console.error` + `NextResponse.json({ error }, { status: 500 })` on failure.

## 8. Client state & caching

- **No Redux, Zustand, or Jotai.** State is React Context plus Convex live queries.
- Contexts: [components/UserProvider.tsx](../components/UserProvider.tsx) (session), [lib/theme-context.tsx](../lib/theme-context.tsx) (theme), `components/admin/AdminContext.tsx`, `components/feedback/FeedbackProvider.tsx`.
- Bespoke `localStorage` TTL caches sit in front of expensive or external reads: [lib/stats-cache.ts](../lib/stats-cache.ts) (5 min), [lib/wca-cache.ts](../lib/wca-cache.ts), [lib/admin-cache.ts](../lib/admin-cache.ts) (+ `lib/hooks/useAdminCache.ts`), [lib/coach-cache.ts](../lib/coach-cache.ts).
- **No optimistic updates.** Convex reactivity is relied on instead.
- Theme preferences are persisted twice: `localStorage["cubedev-theme-preferences"]` and Convex. The DB wins on load.

### 8.1 Offline & PWA

CubeDev installs as a PWA. The **timer, statistics and Algorithm Trainer practice work offline**. Everything else needs a connection and says so up front: its page shows an `OfflineGate`, its sidebar entry is disabled, and controls that save to the account are disabled with the reason (never "try it and get an error").

**Solves are local-first.** Recording, editing, penalising or deleting a solve writes an operation to an outbox in IndexedDB *before* anything is sent. One database per user (`cubedev-offline-<convexUserId>`), so accounts on a shared device never mix.

| Piece | File | Role |
|---|---|---|
| Outbox rules | [lib/offline/outbox.ts](../lib/offline/outbox.ts) | Pure: operation types, folding (a +2 on an unsent solve edits its create; deleting it forgets it), backoff, error classes |
| Sync engine | [lib/offline/sync-engine.ts](../lib/offline/sync-engine.ts) | Uploads oldest-first in batches of 100 while the Convex socket is connected and the user is signed in. Backoff with jitter; auth failures wait for sign-in; refused ops are kept as *failed*, never dropped. Solves and trainer practice upload in separate lanes, so one can't hold up the other. After three server failures it halves the batch to find one operation at fault, checks the server is healthy with an empty batch, and only then marks it failed. Web Locks: one tab uploads, and the others check back in case it closed |
| Storage | [lib/offline/idb.ts](../lib/offline/idb.ts) | Minimal IndexedDB wrapper |
| Cached history | [lib/offline/cached-history.ts](../lib/offline/cached-history.ts) | Adds synced changes to the timer's offline copy, from whichever page is open |
| Session check | [lib/session-check.ts](../lib/session-check.ts) | Asks the server about the session with a time limit. Only a 401 is "signed out"; signing out offline is remembered and finished later |
| Account queries | [lib/hooks/useAccountQuery.ts](../lib/hooks/useAccountQuery.ts) | `useQuery` for the user's own data: waits for a confirmed sign-in (these queries throw without one) and keeps the last answer through a reconnect |
| View | [lib/offline/merge.ts](../lib/offline/merge.ts) | Server solves + pending outbox → what the timer and statistics show |
| Shared rules | [lib/offline/sync-rules.ts](../lib/offline/sync-rules.ts) | Batch size, id format, `solvedAt` clamping; imported by client and server |
| Server | [convex/solveSync.ts](../convex/solveSync.ts) | Idempotent apply; a solve whose session was deleted elsewhere goes to "Recovered offline solves" |
| React | [components/offline/](../components/offline/) | `OfflineSyncProvider` (`useOfflineSync`, `useConnectivity`, `useSignOut`), header `SyncStatusButton`, per-solve `SolveSyncMark`, sign-out guard |
| Offline UX | [components/offline/OfflineGate.tsx](../components/offline/OfflineGate.tsx) | `OfflineGate` for online-only pages: a warning `CalloutCard` ("You're offline" + one `reason` sentence) and cards for what still works. Variants: `app` (Cube Lab), `site` (public pages, keeps the site header and footer), `inline` (inside a page). A page in use when the connection drops is hidden behind the notice but stays mounted, so typed text returns with it; a running round (`keepInView`) stays visible under a banner. The pages that work offline are listed in [offline-pages.ts](../lib/offline/offline-pages.ts) (the service worker stores the same ones); everywhere else, menus use `OfflineLink`, which is disabled offline. `OfflineSyncProvider` decides the status once: `useNetwork()` tests the network with a request as soon as a page opens (public pages and WCA tools use this), and `useIsOffline()` adds the live Convex connection being gone for 5 seconds or never up within 8 (Cube Lab uses this). On localhost the test asks Convex, because the local site answers without a network. `OfflineFieldset` disables account-saved settings. Online-only Cube Lab sections are listed once in `ONLINE_ONLY` in [CubeLabLayout.tsx](../components/CubeLabLayout.tsx) |
| Trainer offline | [lib/algorithms/offline-queue.ts](../lib/algorithms/offline-queue.ts), [TrainerPackKeeper](../components/algorithm/TrainerPackKeeper.tsx) | The server's `getOfflinePack` (tracked algorithms + state, next new ones, limits) is stored per user; offline, unsynced practice is replayed on it and queues are built with the same rules as `getPracticeQueue`. Answers go through the outbox to `trainer.pushTrainerOps`, which schedules each from the moment it was given (up to 7 days late) |

Rules:

- **Connectivity is the Convex socket** (`useConnectivity()`), not `navigator.onLine`. A change is synced only when the server's answer says so.
- Solves with a `clientSolveId` keep the history id `c:<clientSolveId>` before and after upload. Address solves through `targetFor()`; never send a history id to a Convex mutation.
- Offline, the timer opens from the cached sessions/history (`cubelab-timer-cache-<userId>-*`). Creating, renaming or deleting sessions and importing need a connection.
- An operation that may have reached the server (`sent`) is never folded into or forgotten: a later edit or delete is queued behind it.
- Load the signed-in user's data with `useAccountQuery`, never plain `useQuery`: after an expired session a plain query takes the page down.
- Sign out through `useSignOut()`: it clears this account's cached data and asks first when changes haven't synced.

**Service worker** ([lib/pwa/service-worker.js](../lib/pwa/service-worker.js), served by [app/sw.js/route.ts](../app/sw.js/route.ts) with the build version so every deploy updates it): build files cache-first, pages that work offline network-first with their stored copy, every other page [/offline](../app/offline/page.tsx) when there is no network, icons and logos from the cache and refreshed behind it, never `/api`, `/admin`, `/auth`, RSC payloads or other origins. The route also lists every file of the build; once a signed-in user has Cube Lab open, [OfflineFiles](../components/pwa/OfflineFiles.tsx) asks the worker to store them all (not on Data Saver), so parts never opened online work offline too. Caching is off in development (set `NEXT_PUBLIC_ENABLE_SW_CACHING=true` to try it). A new version waits; [ServiceWorkerManager](../components/pwa/ServiceWorkerManager.tsx) offers a reload, never mid-solve. Manifest: [app/manifest.ts](../app/manifest.ts).

## 9. Environment variables

From [.env.example](../.env.example):

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | Convex deployment URL |
| `NEXT_PUBLIC_CUBIE_BACKEND_URL` | Cubie FastAPI base URL |
| `WCA_CLIENT_ID`, `WCA_CLIENT_SECRET`, `WCA_REDIRECT_URI` | WCA OAuth app credentials (server-only) |
| `JWT_SECRET_KEY` | Signs the session and Cubie JWTs, and authorizes `upsertUser` (set the same value in Convex) — minimum 64 chars |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `CONTACT_EMAIL_TO` | Contact-form email |
| `ADMIN_EMAIL` | Comma-separated admin allowlist (used by `/api/admin/verify`; not in `.env.example`) |

VAPID keys for web push are configured on the Convex deployment, not in the Next.js env.

Anything not prefixed `NEXT_PUBLIC_` is server-only and must never be referenced from a client component.
