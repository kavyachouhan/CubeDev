# CubeDev — Offline-First & PWA Technical Audit

**Audit date:** 2026-12-17 · **Branch:** `offline` · **Audited stack:** Next.js 16 (Turbopack) · React 19 · Convex 1.46 (installed) · Vercel
**Scope:** audit and architecture. Phases 0–3 of the roadmap are now implemented; see *Implementation status* below and [Architecture.md §8.1](./Architecture.md) for how the shipped pieces fit together.

## Implementation status

| Phase | Status | Notes |
|---|---|---|
| 0. Reliability fixes | **Done** | Auth recheck after a network outage ([ConvexClientProvider.tsx](../components/ConvexClientProvider.tsx)); `clientSolveId` + clamped `solvedAt` via the new batched [convex/solveSync.ts](../convex/solveSync.ts) (the old `saveSolve` stays for the no-IndexedDB fallback); stats cache no longer deletes itself, and the dead `"solves"` fallback key now reads the timer's `"history"` |
| 1. Installable shell | **Done** | [app/manifest.ts](../app/manifest.ts), icons in `public/icons/` ([scripts/generate-pwa-icons.mjs](../scripts/generate-pwa-icons.mjs)), versioned worker at `/sw.js` ([app/sw.js/route.ts](../app/sw.js/route.ts)) with push preserved, [/offline](../app/offline/page.tsx), update prompt that waits out a solve, install + storage controls in Settings → App & offline |
| 2. Offline Timer + Statistics | **Done, with one deliberate cut** | IndexedDB outbox per user, sync engine, sync status UI, per-solve marks, sign-out guard, stats from cached + pending solves. **Cut:** creating, renaming and deleting *sessions* offline (they need a connection and say so). Offline solves go into existing sessions. The read-only mirror stays in the existing localStorage caches instead of moving to IndexedDB: it was already per-user and small (≤500 solves), and moving it added risk without changing what users get |
| 3. Offline trainer practice | **Done** | Practice (all modes) from a stored pack; answers, introductions, undo and session summaries go through the shared outbox to `trainer.pushTrainerOps`, which accepts practice up to 7 days old dated by when it happened (tests prove it schedules identically to online). Answers overtaken on another device come back `stale` and the user is told. "I already know this" and the other trainer pages need a connection and say so |
| Offline UX for online-only features | **Done** | Coach, Competitions, Challenge Rooms, Cubie, cuber profiles, the WCA lookup tools and the content pages (home, about, contact, help, credits, privacy, terms) show a "You're offline" notice with what still works; their sidebar entries are disabled. Session create/rename/delete, import, account-saved settings and timer Appearance are disabled up front with the reason; local settings (timer behaviour, keyboard shortcuts) keep working |
| 4. Optional | Not started | Offline Coach, creating sessions offline, Background Sync |

### Second audit (2026-12-31)

A review of the shipped phases found gaps in what happens when things go wrong part-way. Fixed:

| Area | What was wrong |
|---|---|
| Sync | An edit or delete could be lost after a partly failed upload; one bad operation blocked every later one; a solve could stay on "Syncing" while another tab was uploading; practice summaries could be stored twice |
| Sessions | An expired session crashed the timer and hid the unsynced solves; signing out offline didn't last; a slow connection held up opening; a server error signed people out |
| Storage | A database connection closed by the browser stopped every later solve from saving |
| Offline files | Parts never opened online (edit dialog, other events' scramblers) failed offline; a full disk or an audio request could break a page even online; the logo was missing |
| What is shown | A one-second drop replaced pages in use; "Offline" appeared to signed-out visitors and on every load; refused practice was called "Delete"; statistics could use the older of two copies; lifetime records and the heatmap were empty offline |

**Deploy order:** Convex functions and schema first, then the web app: the client sends an `owner` argument that older functions refuse.

**Not covered by automated tests:** a real reconnect against a Convex deployment (the e2e environment has none), installing on Android and iPhone, and Firefox.

## Context

CubeDev is fully online today. Cubers practise in places with bad or no connectivity: competition venues, travel, basements. In those places the timer, the stats and the algorithm practice are what matter, and today all of them break. The goal is an installable PWA with a *reliable* offline experience for practice features, without rebuilding the app or making everything offline.

**Headline finding.** The most urgent problem is not a missing PWA. **The timer already loses data on a flaky connection.** `saveSolve` is server-first ([useSolveOperations.ts:31-66](../components/timer/hooks/useSolveOperations.ts#L31-L66)). When the network drops, the Convex client keeps the mutation in an in-memory queue, so the `await` simply hangs. The solve never appears in history, the scramble doesn't advance ([useTimerPageController.ts:502-511](../components/timer/hooks/useTimerPageController.ts#L502-L511)), and closing or reloading the tab throws the solve away. Fixing this is worth doing even if the PWA is never shipped.

---

## A. Current Architecture Assessment

| Layer | What exists | Offline relevance |
|---|---|---|
| Rendering | Next.js App Router. Every `page.tsx` is `"use client"`; each `layout.tsx` only exports metadata ([docs/Architecture.md §3–4](./Architecture.md)). All data is fetched client-side | **Good fit.** Page HTML carries no user data, so the app shell can be cached safely and shared between users |
| Backend | Convex: queries/mutations over a WebSocket ([ConvexClientProvider.tsx](../components/ConvexClientProvider.tsx)). The only database | `useQuery` results are not persisted, so a cold start offline shows skeletons forever |
| Convex client (verified in `node_modules/convex@1.46.0`) | Pending mutations sit in an **in-memory** `Map`, are resent on reconnect, and are deduplicated only within the same client session (`request_manager.ts:193-230`). Actions in flight are failed on reconnect. `useConvexConnectionState()` and `subscribeToConnectionState()` are available | Short drops with the tab open are already survivable. Reloads, tab closes, and offline cold starts are **not** |
| Auth | WCA OAuth → httpOnly `cubedev_session` cookie (**7 days**). Convex `customJwt` ES256 token minted by `/api/auth/convex-token` (**1 hour**) ([lib/session.ts:15-17](../lib/session.ts#L15-L17)). All functions use `requireMatchingUser` ([convex/auth.ts:58](../convex/auth.ts#L58)) | Server-side authz is solid. Offline issue: see the auth-recheck gap in F |
| Session UI state | [UserProvider.tsx:58-91](../components/UserProvider.tsx#L58-L91) distinguishes a network error (keep the cached `wca_user`) from a 401 (sign out) | **Already offline-tolerant.** Reuse as is |
| Local persistence | Ad-hoc localStorage TTL caches: timer `cubelab-timer-cache-{userId}-{sessions,currentSession,history}` ([useLocalStorageManager.ts](../components/timer/hooks/useLocalStorageManager.ts)), [stats-cache.ts](../lib/stats-cache.ts) (5 min), [coach-cache.ts](../lib/coach-cache.ts) (10–60 min), [wca-cache.ts](../lib/wca-cache.ts). No IndexedDB anywhere | Caches are read-only mirrors. **None of them queue writes.** TTL caches delete themselves on expiry, which is the opposite of what offline needs |
| Idempotency | Trainer reviews already use `clientReviewId` plus the `by_user_client_id` index, and `expectedReviewCount` for optimistic concurrency ([convex/trainer.ts:142-224](../convex/trainer.ts#L142-L224)) | **The pattern to copy for solves.** Solves currently have no client ID, and `solveDate` is stamped with server `now` ([convex/users.ts:826-902](../convex/users.ts#L826-L902)) |
| Scrambles | cubing.js, generated in the browser via dynamic import plus a worker ([lib/cubing/scramble.ts](../lib/cubing/scramble.ts)) | Works offline once its chunks are cached |
| SRS | `applyReview` (FSRS-5) is pure and deterministic, shared by client and server ([lib/algorithms/srs.ts](../lib/algorithms/srs.ts)) | Offline trainer scheduling is technically feasible |
| Service worker | `public/sw.js` (now [lib/pwa/service-worker.js](../lib/pwa/service-worker.js)): push and notification-click only, **no fetch handler**, `skipWaiting()` plus `clients.claim()`. Registered **only when a user enables push** ([lib/notification-utils.ts:62-77](../lib/notification-utils.ts#L62-L77)) | Must be extended **at the same URL and scope**, or existing push subscriptions break |
| Manifest / icons | None. No `app/manifest.*`, no `appleWebApp`/`themeColor` metadata. Logos are 2048×2048 PNGs | Needs to be added |
| CSP ([next.config.ts](../next.config.ts)) | `worker-src 'self' blob:`, `connect-src 'self' https: wss:` | Already compatible with an SW and a manifest. No change needed |
| Activity signal | `setActivity("timer", …)` already stops prompts from interrupting a solve | Reuse it so update prompts and sync toasts never fire mid-solve |

---

## B. Offline Compatibility Matrix

Legend: **FO** Fully Offline · **PO** Partially Offline · **ON** Online Only · **NW** Not Worth Making Offline (now)

| Feature (route) | Class | Fully offline | Needs cached data | Needs backend | Value | Effort |
|---|---|---|---|---|---|---|
| **Timer** `/cube-lab/timer` | **FO** (after one online visit) | Timing, inspection, stackmat/manual modes, scrambles, penalties, notes, splits, delete/edit, session switching and creation | Session list and the last 500 solves | Sync only | **Very high** | Medium |
| **Statistics** `/cube-lab/statistics` | **PO** | Averages, PBs, charts and distribution over the local mirror (≤500 recent + pending) | Last `userEventStats` (lifetime totals), heatmap | Lifetime totals and full history beyond the mirror | High | Low–Medium |
| **Algorithm Trainer — practice** `/practice` | **PO** | Recall cards and grading against a queue snapshotted while online | Due queue, progress rows and case data for active sets (not the full 800 KB catalogue) | Library browsing beyond the snapshot, set import/export, custom-set editing | High | **High** (scheduling and day validation) |
| Trainer — library/sets/cases/stats | PO (read-only, stale) | — | Last viewed data | Editing | Medium | Low once the cache exists |
| **Coach** `/cube-lab/coach` | **PO** (read-only + check-offs) | Viewing the cached plan, today's tasks and recent journal entries | Plan, profile, recent journal entries | Plan generation (a deterministic rule engine in a Convex mutation, not AI), goals, progress snapshots | Medium | Low (read) / Medium (writes) |
| **Cubie AI** `/cube-lab/cubie`, `/chat` | **ON** | — | — | LLM backend | — | — |
| **Competition Simulator — run** | **NW** now (PO possible) | Rounds are client-timed; Convex's in-memory queue already covers short drops | Competition record from the WCA API, sounds (5.3 MB) | Create/complete simulation, browse competitions | Low–Medium | Medium |
| Inspection Violation Trainer / Judge Error Simulator | **FO** for free | Already localStorage-only | Shell only | None | Medium | ~0 (comes with shell caching) |
| **Challenge Rooms** | **ON** | — | — | Live multiplayer, ranking | — | — |
| **WCA Tools — Average Calculator** | **FO** for free | Pure computation ([registry.ts:70-75](../lib/wca-tools/registry.ts#L70-L75)) | Shell | None | Low–Medium | ~0 |
| WCA Tools — Kinch / SoR / Compare / Birthday / Record Streak | **NW** (existing TTL cache is enough) | — | Already cached in localStorage for 30 min–12 h | WCA API | Low | — |
| **WCA Profile** `/cuber/[wcaId]`, directory | **NW** | — | — | WCA API + Convex | Low | — |
| Me / Settings, Notifications | ON | — | — | Account mutations | — | — |
| Help Center, About, Terms, Privacy | NW (offline fallback page only) | — | — | — | Very low | — |
| Admin | **ON — explicitly exclude from SW caching** | — | — | — | — | — |
| Auth (WCA OAuth) | ON | — | — | OAuth | — | — |

---

## C. PWA Feasibility

**Verdict: ready with modest changes.** The client-rendered App Router setup suits an app-shell model, and no framework change is needed.

Required changes:

1. **Manifest:** `app/manifest.ts` (Next.js metadata convention, per the [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps)). Fields: `id: "/"`, `start_url: "/cube-lab/timer?source=pwa"`, `scope: "/"`, `display: "standalone"`, `theme_color`/`background_color` from the design tokens, and `shortcuts` (Timer, Practice, Statistics). Add `screenshots` (wide and narrow) for the richer install UI.
2. **Icons:** generate 192, 512 and 512-maskable PNGs plus a 180 `apple-touch-icon` from the 2048 logo, as static files in `public/icons/`. Also add `appleWebApp` and `viewport.themeColor` to [app/layout.tsx](../app/layout.tsx) metadata.
3. **Service worker with a fetch handler:** Chrome dropped the fetch-handler requirement for *menu* install (Chrome 108 mobile / 112 desktop), but the **install prompt still needs one**, and empty handlers are ignored ([Chrome: Revisiting installability criteria](https://developer.chrome.com/blog/update-install-criteria)).
4. **Always register the SW** (production only) from a small client component in the root layout, not only when push is enabled.
5. **SW versioning:** `public/sw.js` is a static file, so it is byte-identical across deploys and **will never update**. Serve it instead from a route handler `app/sw.js/route.ts` (same `/sw.js` path, so push subscriptions survive) and inject the build ID (`VERCEL_GIT_COMMIT_SHA`). Use `Cache-Control: no-cache`.
6. **Install UX:** use `beforeinstallprompt` on Chromium. On iOS there is no prompt, so show a one-time "Share → Add to Home Screen" hint (standalone detection via `navigator.standalone` / `display-mode`).

**Tooling decision: no new SW dependency.** `next-pwa` is unmaintained. Serwist's Turbopack integration (`@serwist/turbopack`) exists, but its production support under Next 16 isn't clearly confirmed and it adds `esbuild-wasm` to the build ([Serwist Turbopack docs](https://serwist.pages.dev/docs/next/turbo)). Extend the existing hand-written SW instead (~200 lines). The caching needs here are narrow enough for that.

**Platform notes**

| Platform | Notes |
|---|---|
| Android Chrome / desktop Chromium / Edge | Full install, prompt, push, Background Sync available |
| iOS / iPadOS Safari | Install via Share sheet only. Push only when installed (16.4+). **Script-writable storage (IndexedDB, Cache API, SW registration) is evicted after 7 days of Safari use without interaction, but installed home-screen apps are exempt** ([web.dev storage](https://web.dev/articles/storage-for-the-web), [WebKit storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/)). Treat "install the app" as the recommended iOS path for offline. No Background Sync |
| Firefox desktop | No install UI for PWAs. The SW and offline still work in-tab. No Background Sync ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API), [caniuse](https://caniuse.com/background-sync)) |

---

## D. Recommended Architecture

### D1. Service worker caching (extends `/sw.js`; push code kept as is)

| Request | Strategy |
|---|---|
| `/_next/static/**` (hashed, immutable: JS, CSS, `next/font` files, cubing.js chunks and its worker) | **Cache-first**, filled at runtime, LRU cap (~300 entries), per-build cache name |
| Navigations to `/cube-lab/timer`, `/cube-lab/statistics`, `/cube-lab/algorithm-trainer/practice` | **Precached on install** (HTML, plus the `<script>`/`<link>` assets parsed out of it). Network-first with a 3 s timeout → cached copy |
| Other `/cube-lab/*` navigations | Network-first → cached copy of that URL → the timer shell → `/offline` |
| Other navigations | Network-first → `/offline` (a precached static page linking to Timer/Practice) |
| RSC fetches (`RSC: 1` header / `?_rsc=`) | **Network-only.** On failure Next falls back to a hard navigation, which the navigation handler serves. *Verify early (risk R3)* |
| Icons, logo, `cube-icons/` | Precache |
| `sounds/competition/*` (5.3 MB) | Cache on first use only, never precache |
| `/api/**`, `/admin/**`, `/auth/**`, cross-origin (Convex WS, WCA, Appwrite) | **Never cache** |

**Asset warm-up:** after each online page load, the page posts the `/_next/static` URLs it actually loaded (`performance.getEntriesByType("resource")`) to the SW so they get cached. This catches lazy chunks (cubing.js scramble worker, twisty, trainer views) without a build-time precache manifest.

**Updates:** remove the unconditional `skipWaiting()`. The new SW installs and waits. The app shows a "New version, reload" toast, **suppressed while `activity.timer` is active**, and posts `SKIP_WAITING` (the handler already exists). On `activate`, delete caches older than the **previous** version, so pages still running the old version can load their chunks. Also check whether Vercel Skew Protection is enabled.

### D2. Local storage: IndexedDB, one DB per user

- **IndexedDB** via a small in-repo wrapper (~80 lines over the native API; no `idb`/Dexie dependency needed for 3–4 stores). localStorage is synchronous, capped at ~5 MB, and unsafe for a write queue.
- **DB name `cubedev-{convexUserId}`.** This isolates accounts on shared devices, and logout can delete exactly one DB.
- Stores:
  - `outbox`: pending operations, keyed by `opId`, indexed by `seq`
  - `solves`: local mirror plus pending solves, keyed by `clientSolveId` / server id
  - `sessions`
  - `snapshots`: cached query results such as `userEventStats` and trainer queues, each with `fetchedAt`
  - `meta`: schema version, last sync time
- Call `navigator.storage.persist()` after the first offline-queued write, and on install ([web.dev persistent storage](https://web.dev/articles/persistent-storage)). Monitor `navigator.storage.estimate()`.
- Migrate the existing `cubelab-timer-cache-*` localStorage keys into IndexedDB once, then delete them.

### D3. Sync engine (outbox pattern, built on the Convex client)

```
UI action ─► local write (IDB mirror + outbox, one IDB transaction) ─► UI updates instantly
                                                   │
            triggers: new op · Convex WS reconnect · visibilitychange→visible · app start · backoff timer
                                                   ▼
            drain(): if authenticated && isWebSocketConnected ─► batch ≤100 ops ─► convex.mutation(api.sync.pushSolves)
                     ─► per-op result: applied | duplicate | gone | rejected ─► update mirror, delete op
```

- **Transport:** call the existing `ConvexReactClient.mutation` (it already handles auth tokens and the WS). No new HTTP API, and no SW-side sync. The SW would need Convex auth, which adds risk and complexity.
- **Connectivity truth:** use `useConvexConnectionState().isWebSocketConnected` plus `useConvexAuth().isAuthenticated`, and treat the **mutation ack** as the only proof of sync. `navigator.onLine` is a hint only, used to trigger a fast retry.
- **Ordering:** FIFO by `seq`. Ops for the same entity are **coalesced** before sending: a penalty edit on an unsynced solve folds into its `create` op; deleting an unsynced solve removes its ops.
- **Retry:** exponential backoff with full jitter, 1 s → 5 min cap, reset on reconnect. Error classes:
  - *transient* (network/timeout/5xx-like): retry
  - *auth* (`Not authenticated`/`Not authorized`): pause the queue and show "Sign in to sync N solves". **Never drop**
  - *permanent validation*: mark the op `failed`, keep it, and show it with Retry / Discard / Export options
- **States shown in the UI:** `pending` · `syncing` · `synced` · `failed`, with a per-solve dot in history and a header chip: "Offline · 12 solves saved on this device" / "Syncing…" / "All synced ✓" / "2 failed, tap to review".
- **No Background Sync API in v1.** It is Chromium-only, and draining from the SW would require auth in the SW. In-page draining on open, reconnect and visibility covers the realistic cases. Revisit in Phase 4.
- **Single drainer across tabs:** `navigator.locks.request("cubedev-sync-{userId}")`, with BroadcastChannel to refresh other tabs.

### D4. Server changes (Convex) for idempotency and correct timestamps

- `solves`: add optional `clientSolveId` and index `by_user_client_id` (the same pattern as `algorithmReviews`). `saveSolve` and a new batched `pushSolves` return the existing id when there is a duplicate.
- Accept a client `solvedAt`, **clamped** to `[now − 30 days, now + 5 min]`. Outside that range, use `now` and log `solve_time_clamped`. This keeps offline solves on the day they happened (heatmap, streaks).
- `sessions`: add optional `clientSessionId` so offline session creation is idempotent. The outbox maps `clientSessionId` → server id once acked.
- `pushSolves` batches inserts, recounts `solveCount` **once per session**, and schedules `recalculateUserEventStats` **once per event**, not per solve. The current `saveSolve` `.collect()`s the whole session for every insert ([users.ts:869-873](../convex/users.ts#L869-L873)), which a 200-solve sync would amplify.
- All args stay optional, so old clients keep working.

### D5. Conflict resolution (deliberately simple; solves are single-owner, append-mostly)

| Case | Rule |
|---|---|
| Two devices create solves | No conflict: unique `clientSolveId` |
| Edit (penalty/notes/tags) on two devices | Field-level last-writer-wins by server arrival. Acceptable for a single-owner record. Log `solve_edit_overwritten` when the server row changed after the client's base `updatedAt` |
| Edit or delete vs. delete | **Delete wins.** An update to a missing solve returns `gone`, and the op is dropped silently because the user intent is already satisfied |
| Offline solves into a session deleted elsewhere | **Never drop.** The server returns `session_missing`, and the client recreates a "Recovered offline solves" session and reassigns them |
| Trainer reviews | Keep `expectedReviewCount`. A `stale` result on replay is surfaced as "practiced on another device, not counted for scheduling", not silently discarded (see E3) |

---

## E. Feature-Wise Implementation Plan

### E1. Timer — implement (Phase 2)

- Make `useSolveOperations` **local-first**: write to IDB, update history, **advance the scramble immediately**, enqueue. Server ids replace `clientSolveId` on ack.
- Merge in `sessionSolves` ([useTimerPageController.ts:296-320](../components/timer/hooks/useTimerPageController.ts#L296-L320)): server rows plus pending rows, deduplicated by `clientSolveId`.
- Preserve scramble, raw time, both penalty fields, splits, timerMode and mbld. `finalTime` stays server-recomputed.
- Batch import stays **online-only** (large and rare). Disable it offline with an explanation.
- Reuse [lib/cubing/penalty.ts](../lib/cubing/penalty.ts) and [lib/cubing/solve-io.ts](../lib/cubing/solve-io.ts) (`reviveSolve`) for the mirror.

### E2. Statistics — implement (Phase 2)

- Compute from the IDB mirror (≤500 recent + pending), the same as today's 500-solve client-side computation.
- Show lifetime totals from the cached `userEventStats` snapshot, labelled "as of {date}".
- Fix two existing bugs:
  - [stats-cache.ts](../lib/stats-cache.ts) **deletes** expired data. Change it to stale-while-revalidate.
  - The [CubeLabStats.tsx:137](../components/CubeLabStats.tsx#L137) fallback reads `"solves"`, but the timer writes `"history"`, so the fallback is dead code.
- Reconcile automatically: Convex reactivity refreshes after the drain, and the pending overlay disappears as ids get acked.

### E3. Algorithm Trainer — implement practice only (Phase 3)

- While online, snapshot the practice queue, the progress rows and the case data for the **user's active sets only** (ZBLL alone is 500 KB, so don't cache the whole catalogue).
- Offline: grade cards against the snapshot, apply `applyReview` locally for UI feedback, and enqueue reviews with their existing `clientReviewId`, plus `reviewedAt` and the `day` they happened on.
- **Server change:** `requireToday` ([trainer.ts:42-47](../convex/trainer.ts#L42-L47)) rejects any non-today day. Allow a past `day` within 7 days when it matches a clamped `reviewedAt`, and pass that `reviewedAt` as `now` to `applyReview`. Daily stats get bumped on the correct `dayKey`.
- Replay in order per algorithm so the `expectedReviewCount` chain holds. A `stale` result means another device reviewed in between. Keep it as a practice record and show it, without rescheduling.
- Offline undo just removes the unsent op.
- Set/custom-set editing, import/export and Already Known stay **online-only** (disabled offline, with a reason).

### E4. Coach — read-only plus check-offs (Phase 4)

- Change [coach-cache.ts](../lib/coach-cache.ts) TTL eviction to stale-while-revalidate and show "Offline, plan as of {date}".
- Queue `updateActivityCompletion` / `skipTrainingDay` (small, idempotent-ish toggles; add a client op id).
- **Online-only, with a clear message:** plan generation, goal changes, progress snapshots, journal writing (forms with media uploads via Appwrite). Cubie stays online-only: "Cubie needs an internet connection".

### E5. Competition Simulator, Challenge Rooms, WCA Tools — keep online

- Simulator: browsing and creation need the WCA API and Convex. A simulation that is already running survives short drops through Convex's in-memory queue. Add only a "connection lost, results will save when back online — don't close this tab" banner, using `useConvexConnectionState`. The Inspection and Judge trainers work offline once the shell is cached.
- Challenge Rooms: online-only by nature. Show an offline banner and disable submission.
- WCA Tools: the Average Calculator works offline via the shell. The others keep their existing TTL cache ([lib/wca-tools/client.ts](../lib/wca-tools/client.ts)).

---

## F. Risks & Trade-offs

| # | Risk | Mitigation |
|---|---|---|
| R1 | **Auth recheck gap:** [ConvexClientProvider.tsx:13-24](../components/ConvexClientProvider.tsx#L13-L24) sets `isAuthenticated=false` when `/api/auth/session` throws offline, and rechecks only on mount or `userUpdated`. After an offline cold start, Convex stays unauthenticated after reconnecting until a reload | Phase 0: retry `refreshSession` on `online`, on `visibilitychange`, and with backoff. Treat a network error as "unknown", not "signed out" |
| R2 | Session cookie expires after 7 days offline | The outbox survives (per-user DB). Show "Sign in to sync N solves". After re-login, drain only if `convexId` matches the DB owner |
| R3 | App Router offline navigation (RSC fetch fallback) behaves differently than expected | Spike in Phase 1. Worst case: client navigation between the 3 precached routes uses full reloads while offline |
| R4 | Version skew: cached HTML references chunks from an old build | Per-build caches, keep the previous generation, waiting-SW update flow, Vercel Skew Protection |
| R5 | iOS eviction (non-installed), any browser under storage pressure | Install recommended on iOS, `persist()`, a visible "N unsynced on this device" count, and a manual "Export unsynced solves" (reuse the existing export) as last-resort backup |
| R6 | Shared devices and logout | Logout with pending ops warns: "3 solves not yet synced: Sync now / Keep on this device / Delete". Account deletion clears IDB (extend [AccountDeletionSection.tsx](../components/settings/AccountDeletionSection.tsx)). Note: [UserProvider.signOut](../components/UserProvider.tsx#L124-L128) currently leaves the per-user timer caches behind, so deleting them is part of the fix |
| R7 | Sensitive data at rest | Store only solve/trainer data in IDB. No tokens: the session is an httpOnly cookie and `wca_user` is already stripped by `withoutAccessToken`. Never cache `/api/*`. Cached HTML contains no user data |
| R8 | Device clock wrong → wrong `solvedAt` / trainer day | Server clamp plus logging. The trainer already shows the message "Your device's date looks wrong" |
| R9 | Trainer offline adds real scheduling complexity (day validation, concurrency) | Kept to Phase 3, behind a feature flag, after the Timer proves the outbox |
| R10 | Maintenance cost of a hand-written SW | Keep it under ~250 lines with unit-testable pure helpers (route matching, cache naming). Document it in [docs/Architecture.md](./Architecture.md) |
| R11 | Push regression when replacing `public/sw.js` | Same path `/sw.js`, same scope `/`, push/notificationclick code copied verbatim, CI test that the route returns JS with the push handler |

**Observability:** use the existing [lib/logger.ts](../lib/logger.ts) and `@vercel/analytics` events. Client events: `sync_drain` (ops, duration, oldest-op age), `sync_failed` (class, code), `outbox_size_on_start`, `sw_version_activated`, `storage_persisted`. Convex logs: `solve_duplicate_ignored`, `solve_time_clamped`, `session_missing_recovered`. An admin timer-analytics tile can show the duplicate rate and the median sync lag.

---

## G. Prioritised Roadmap

(Rough effort for one developer.)

| Phase | Scope | Why first | Effort |
|---|---|---|---|
| **0. Reliability fixes** (no PWA yet) | R1 auth recheck · `clientSolveId` + clamped `solvedAt` in `saveSolve` · stats-cache SWR + dead `"solves"` key fix · timer shows "Saving… / not saved" instead of hanging silently | Fixes data loss that already happens today | 2–3 days |
| **1. Installable shell** | Manifest, icons, `app/sw.js/route.ts` (versioned, push preserved), always-register, static/navigation caching, `/offline`, update toast, iOS install hint | Installability plus offline launch. Low risk | 4–5 days |
| **2. Offline Timer + Statistics** ← *minimum meaningful launch* | IDB layer, outbox, sync engine, `pushSolves`, offline sessions, sync status UI, logout handling, localStorage migration, telemetry | The thing cubers need with no signal | 1.5–2 weeks |
| **3. Offline trainer practice** | Queue snapshot, offline grading, `requireToday` relaxation, stale handling | High value, high complexity. Reuses Phase 2's outbox | 1.5–2 weeks |
| **4. Optional** | Coach stale view + check-offs, simulator banner, Background Sync on Chromium, persist prompts | Incremental | As capacity allows |

---

## H. Final Verdict

**Yes, worth doing, with a narrow scope.** CubeDev's core loop (time a solve, see stats, drill algs) is exactly what people do away from a reliable connection. The architecture (client-rendered pages, single-owner data, an existing idempotency pattern in the trainer, a pure SRS engine, an offline-tolerant `UserProvider`) makes it achievable without a rewrite or new frameworks.

**Minimum meaningful launch = Phases 0 + 1 + 2:** an installable app that opens offline to the timer, records every solve locally, syncs automatically with visible status, and never duplicates or loses a solve. The trainer comes next. Coach goes read-only. Cubie, Challenge Rooms, WCA lookups, the simulator and admin stay online and show honest "needs connection" states.

---

## Verification (for the implementation phases)

CI runs typecheck, vitest, and Playwright against the production build (the only place the service worker caches). Locally: `PLAYWRIGHT_SERVER=production PLAYWRIGHT_CHANNEL=chromium PLAYWRIGHT_PORT=3100 npm run test:e2e`.

- **Unit (vitest):** outbox coalescing (create+edit+delete), backoff schedule, error classification, merge of server and pending solves by `clientSolveId`, SW route-matcher helpers.
- **Convex (`npm run test:convex`, convex-test):**
  - `pushSolves` is idempotent: same batch twice gives one row each
  - `solvedAt` clamping
  - `session_missing` recovery
  - auth: another user's `clientSolveId` cannot collide or leak (extend `tests/security/idor.convex.test.ts`)
  - trainer past-day review accepted within the window and rejected outside it
- **API/curl:** `curl -I /sw.js` returns JS, `no-cache`, and contains the push handler and the build id. `/manifest.webmanifest` is valid JSON with the 192/512/maskable icons.
- **E2E (CI, Playwright `context.setOffline`):** visit the timer online → go offline → reload (SW-served) → record 5 solves incl. a +2 and a delete → back online → assert exactly 4 server rows, correct penalties and original timestamps, status chip shows "All synced". Plus logout-with-pending warning, and the update toast not shown during an active solve.
- **Manual:** Chrome DevTools → Application (Manifest installability, SW, Storage); Android install; iOS Add to Home Screen plus offline launch; Firefox in-tab offline.
- `npm run typecheck` and `npm test` stay green.

## Sources

- [Next.js — Progressive Web Apps guide](https://nextjs.org/docs/app/guides/progressive-web-apps)
- [Chrome — Revisiting installability criteria](https://developer.chrome.com/blog/update-install-criteria)
- [web.dev — Storage for the web](https://web.dev/articles/storage-for-the-web) · [Persistent storage](https://web.dev/articles/persistent-storage)
- [WebKit — Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)
- [MDN — Background Synchronization API](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API) · [caniuse — Background Sync](https://caniuse.com/background-sync)
- [MDN — Storage quotas and eviction criteria](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- [Serwist — Turbopack integration](https://serwist.pages.dev/docs/next/turbo)
- Convex client behaviour verified in `node_modules/convex@1.46.0/src/browser/sync/request_manager.ts` (in-memory resend on reconnect) and `src/react/client.ts` (`useConvexConnectionState`)
