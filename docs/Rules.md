# CubeDev — Engineering Rules

> The bar for any change to this codebase, human or AI.
> Last verified on 2027-01-01, on the `offline` branch.

Related: [PRD.md](./PRD.md) · [Architecture.md](./Architecture.md) · [Design.md](./Design.md) · [OfflinePWA.md](./OfflinePWA.md) · [WcaTools.md](./WcaTools.md)

---

## 1. Prime directive: production grade

**The code must be production grade, and the solution must be production grade.** Not a prototype, not a demo, not "works on my machine". This is a live product with real users.

That is not a slogan — it means all of the following, every time:

- **Fully typed.** No `any`. No unexplained `!`.
- **Every failure is visible.** A `catch` that only calls `console.error` is not error handling. The user must be told something went wrong.
- **Diagnostics go through the logger, not `console.*`.** Levelled, structured, and silent at `debug`/`info` in production — §10.
- **Every async surface has three states.** Loading, error, and empty — not just the happy path.
- **Every mutation validates its arguments** and checks that the caller is allowed to do the thing.
- **No dead code.** No commented-out blocks, no unused imports, no orphaned files, no `TODO` left behind.
- **No half-finished features.** Don't merge a stub behind a flag and call it done.
- **Solve the actual problem.** Don't special-case a symptom, don't hardcode around a bug, don't swallow an error to make a warning go away.

A change is **done** only when it works in **light and dark mode, across all five color schemes, on mobile and desktop**. See [Design.md](./Design.md) §10.

## 2. Language & typing

- Props are typed with `interface XProps { … }`. This is the codebase convention — follow it.
- No `any`. Use `unknown` plus narrowing, or write the real type. Convex `Doc<"table">` and `Id<"table">` from `@/convex/_generated/dataModel` exist — use them.
- No non-null assertion `!` unless the invariant is genuinely provable, and then comment why.
- Every Convex function argument gets a `v.*` validator. That is the runtime validation layer.
- **Do not add zod.** It is not a dependency and the project does not use it.
- `tsconfig.json` is `strict: true`. Do not weaken it.

## 3. Components

- `"use client"` only where hooks, state, or browser APIs are actually needed.
- `layout.tsx` stays a **server** component exporting `metadata` and returning `children` — nothing more.
- `page.tsx` stays thin: compose feature components, don't implement features in it.
- One component per file, `PascalCase.tsx`, in the domain folder that owns it.
- Export through the folder's `index.ts` barrel and import through the barrel.
- Hooks are `useXxx.ts` in [components/timer/hooks/](../components/timer/hooks/) or [lib/hooks/](../lib/hooks/), not in a new top-level folder.
- Utilities are `kebab-case.ts` in [lib/](../lib/).

## 4. Comments

**Sensible, production-grade comments only.** A comment is a maintenance liability — it can go stale in a way code cannot — so it has to earn its place.

**Write a comment when it explains something the code cannot:**

- *Why*, not what — a non-obvious decision, a trade-off, a constraint imposed from outside.
- A workaround, with the reason it exists and what would let it be removed (e.g. a cubing.js quirk, a WCA API inconsistency, a Safari bug).
- A non-obvious invariant a future reader could unknowingly break.
- Domain rules that aren't self-evident from the identifiers — WCA regulation details, inspection penalty thresholds, Ao5 trimming rules.
- A short JSDoc block on an exported utility or hook whose contract isn't obvious from its signature.

**Do not write:**

- Comments that restate the code — `// set loading to true` above `setLoading(true)`.
- Section-divider banners and ASCII art inside components.
- Commented-out code. Delete it; git remembers.
- `TODO` / `FIXME` left behind. Either do it, or track it outside the codebase.
- Changelog or attribution comments — `// added by`, `// updated 2026-01-04`, `// new feature`. That's what git blame is for.
- Narration of an edit — `// changed this to fix the bug`. The comment must make sense to someone reading the file cold, with no knowledge that a change happened.

**Style:** full sentences, present tense, no emoji. Keep them next to what they describe, and update them in the same edit as the code — a comment that contradicts the code is worse than no comment.

The best comment is usually a better name. Reach for a well-named variable or an extracted function before reaching for a comment.

## 5. Styling, Tailwind & lint compliance

### Use current Tailwind v4 class names

This project is on Tailwind v4. Deprecated v3 spellings still work in places but are not the convention here. Write the v4 form:

| Don't | Do | Notes |
|---|---|---|
| `text-[var(--primary)]` | `text-(--primary)` | The CSS-variable shorthand. Already fully migrated — keep it that way |
| `flex-shrink-0` | `shrink-0` | Fully migrated |
| `flex-grow` | `grow` | One use remains, in `components/Testimonials.tsx` |
| `break-words` | `wrap-break-word` | Renamed in v4. A few uses remain |
| `bg-opacity-50`, `text-opacity-*` | `bg-black/50`, `text-(--text-primary)/50` | Opacity modifiers replaced the `*-opacity-*` utilities. Fully migrated |
| `focus:outline-none` | `focus:outline-hidden` | v4 repurposed `outline-none`; `outline-hidden` is the utility that keeps the accessible transparent outline. Some v3-era uses remain — see §16 |

Also settled, and covered in detail by [Design.md](./Design.md): no `dark:` variants (§1 there), no gradients, no raw hex or Tailwind palette colors — tokens only.

### Keep code lint-clean

`eslint-config-next` is installed but **no ESLint config file is wired up**, so nothing enforces this automatically. Write code that would pass anyway — the rules that bite most here:

- `@typescript-eslint/no-explicit-any` — see §2.
- `react-hooks/rules-of-hooks` and `react-hooks/exhaustive-deps` — no conditional hooks, no silently incomplete dependency arrays. If you must omit a dependency, comment why (§4).
- `no-unused-vars` — no unused imports, variables, or parameters.
- `@next/next/no-img-element` — use `next/image`. Remote hosts must be registered in [next.config.ts](../next.config.ts).
- `jsx-a11y` basics — `aria-label` on icon-only buttons, real `<button>` elements for click handlers, labels tied to inputs.

Never silence a rule with `eslint-disable` to make something pass. Fix the cause; if the rule is genuinely wrong for the case, disable the single line and explain why in the comment.

Wiring up a flat `eslint.config.mjs` is the correct fix for the missing config, but it is tooling — propose it, don't add it silently (§13).

## 6. Reuse before you create

Before writing anything new, look for it. In order:

1. The domain folder — `components/<domain>/` and its `index.ts`.
2. The component library in [components/ui/](../components/ui/) — `Button`, `Card`, `Modal`, `Menu`, `Field`, `Alert`, `Badge`, `SettingRow`, `EmptyState`, `Skeleton`, `Toast` and more. See [Design.md](./Design.md) §5. A few layout and type classes stay in `globals.css`, such as `.container-responsive` and `.font-statement`.
3. [lib/](../lib/) — `stats-utils.ts`, `date-utils.ts`, `identifier-utils.ts`, `notation-utils.ts`, `phase-splits.ts`, `wca-tools/` (WCA Tools calculations, see [WcaTools.md](WcaTools.md)), the `*-cache.ts` modules.
4. [components/timer/hooks/](../components/timer/hooks/) — `useTimerState`, `useSessionState`, `useSolveOperations`, `useDatabaseSync`, `useKeyboardShortcuts`, `usePersonalBestDetector` and friends. Anything timer-adjacent probably already has a hook.
5. Convex — the query you want likely already exists in `users.ts`, `algorithms.ts`, or `coach.ts`.

Duplicating an existing implementation is a defect, not a shortcut. Extract a shared component the second time you would copy-paste markup.

## 7. Convex

- **Never scan a whole table.** `ctx.db.query("t").collect()` without an index is a production incident waiting to happen. (Anti-pattern in the current code: the admin dashboards, such as [convex/admin.ts](../convex/admin.ts), collect whole tables to compute totals. Do not imitate them.)
- Add an index in [convex/schema.ts](../convex/schema.ts) rather than filtering in JavaScript. Name it `by_<fields>` like the existing ones.
- Queries are pure reads. Side effects belong in mutations; Node-runtime work (`web-push`, `fetch` to external APIs, `nodemailer`) belongs in actions.
- Mutations validate their args **and** authorize the caller before writing.
- Throw `new Error("<message safe to show a user>")`. Never leak internal detail or IDs into the message. Production Convex hides the text of plain errors, so when the client must react to one, throw a `ConvexError` with a code (see `requireSyncUser` in [convex/auth.ts](../convex/auth.ts)).
- Precomputed aggregates (`userEventStats`) exist so reads stay cheap — update them rather than recomputing over `solves`.
- Never edit `convex/_generated/`. Never casually edit `convex/seedFAQ.ts` — it is a one-shot data seed.

## 8. Data fetching

- `useQuery` / `useMutation` from `convex/react`, with the `"skip"` idiom for conditional queries.
- The signed-in user's own data is loaded with [useAccountQuery](../lib/hooks/useAccountQuery.ts), not plain `useQuery`. It waits for a confirmed sign-in, without which these queries throw and take the page down.
- Solves and trainer practice are written through the offline outbox (`useOfflineSync`), not straight to a mutation. See [Architecture.md](./Architecture.md) §8.1.
- Distinguish `undefined` (still loading) from `null` / `[]` (loaded, empty). Rendering an empty state during load is a bug.
- No `useEffect` fetch waterfalls. If you need derived data, derive it in the query or with `useMemo`.
- Reads that hit external APIs (WCA) go through the existing cache modules in [lib/](../lib/), not raw `fetch` from a component.

## 9. Error handling

- Every `catch` must surface something to the user. Log *and* set a visible state.
- **Never `alert()` or `confirm()`.** Use a toast, an `Alert` or `ConfirmDialog`. The codebase has none left — keep it that way.
- Never silently swallow. An empty `catch {}` is banned: if ignoring a failure is right (a blocked `localStorage`, say), a comment inside says why.
- Render errors are caught by [app/error.tsx](../app/error.tsx) and [app/global-error.tsx](../app/global-error.tsx). They are the last resort, not a substitute for handling a failure where it happens.
- Loading states use the existing skeleton components ([components/SkeletonLoaders.tsx](../components/SkeletonLoaders.tsx), [components/timer/TimerSkeletons.tsx](../components/timer/TimerSkeletons.tsx), `components/stats/StatsSkeletons.tsx`, `components/admin/AdminSkeletons.tsx`), which must match the real layout so nothing jumps on load.
- API route handlers: validate, early `400`, and a `try`/`catch` returning `NextResponse.json({ error }, { status: 500 })`.

## 10. Logging

**Production code logs. It does not `console.log`.**

Raw `console.*` is a development tool: it is unstructured, unfiltered, unsearchable, has no severity, ships noise to every user's browser console, and — worst of all — is where secrets accidentally leak. The logger is [lib/logger.ts](../lib/logger.ts). Older code still has more than 100 raw `console.error` calls; convert the ones in files you touch.

**The rule:**

- All diagnostic output goes through the **logger**, never `console.*` directly (and never `print` on the Python side).
- Every log call carries a **level** — `debug` / `info` / `warn` / `error` — and structured context as an object, not string concatenation.
- **`debug` and `info` must be silent in production.** Only `warn` and `error` survive a production build.
- **Never log** tokens, passwords, WCA access tokens, email addresses, full user objects, or request bodies that may contain them. Log identifiers (`userId`, `roomId`, `solveId`), not payloads.
- Logging is **not** error handling. A logged error still needs a user-visible state — see §9.
- Server-side (API route handlers, Convex actions) logging carries the request or job context so a failure can be traced.

The logger is a thin, dependency-free wrapper that writes one structured JSON record per call and applies the level rule above. Usage:

```ts
// no
console.error("Failed to update room:", error);

// yes
logger.error("challenge_room.update_failed", { roomId: room.roomId, error: String(error) });
setError("Couldn't save your changes. Please try again.");
```

Keeping it behind one module means a real sink (Sentry, Axiom, Convex log stream) can be dropped in later without touching call sites. Do not add a logging **dependency** without agreement — see §12.

## 11. Security

- **Never trust client-passed identity for anything destructive or private.** Identity comes from `ctx.auth`, through the helpers in [convex/auth.ts](../convex/auth.ts): `requireUser`, `requireMatchingUser`, `requireAdmin`, and `getIdentityUser` where signed-out callers are allowed. Many older functions still take a `userId` argument; `requireMatchingUser` checks it against the signed-in user. New functions should not take one.
- Also check that the caller owns the record being read or written, not only that they are signed in. Add a case to [tests/security/idor.convex.test.ts](../tests/security/idor.convex.test.ts) for new private data.
- Never log tokens, secrets, or full user objects.
- Server-only secrets stay server-only. Nothing sensitive gets a `NEXT_PUBLIC_` prefix.
- Never commit `.env.local` or real credentials.
- Any `dangerouslySetInnerHTML` must be sanitized. Prefer `react-markdown`, which is already a dependency.
- Admin functionality must be gated on both the client (`AdminProtectedRoute`) and in the Convex function itself.

## 12. Dependencies

Adding a library is a decision, not a convenience. These are settled:

| Need | Use | Do not add |
|---|---|---|
| Icons | `lucide-react` | heroicons, react-icons, SVG sprites |
| Animation | `framer-motion` + `globals.css` keyframes | GSAP, react-spring |
| Scrambles / cube logic | `cubing` (cubing.js) | Hand-rolled scramble generators |
| Persistence | Convex | Prisma, Supabase, direct SQL |
| Styling | Tailwind v4 + CSS custom properties | shadcn/ui, MUI, Chakra, styled-components, emotion |
| State | React Context + Convex live queries | Redux, Zustand, Jotai, Recoil |
| Charts | `recharts` (preferred for new work) | A **third** chart library |
| Validation | Convex `v.*` validators | zod, yup, joi |
| Logging | `lib/logger.ts` (§10) | winston, pino, or a hosted SDK, without agreement |

Class composition uses the in-house [lib/cx.ts](../lib/cx.ts) — a dependency-free join of truthy strings. There is no `clsx`, `tailwind-merge` or CVA; don't add them. Because `cx()` does not resolve conflicts, pass only layout classes (margin, width, grid placement) into a primitive's `className`.

Transient feedback uses the in-house toast in [components/ui/Toast.tsx](../components/ui/Toast.tsx) (`useToast()`); don't add a toast library.

## 13. Do not

- Do not create a `tailwind.config.js/ts`. Tailwind v4 here is CSS-first by design.
- Do not write `dark:` variants — there is no `.dark` class. See [Design.md](./Design.md) §1.
- Do not add new top-level directories (`hooks/`, `types/`, `utils/`, `src/`).
- Do not add authenticated routes outside `/cube-lab/*`. The exceptions are `/me` (settings) and `/admin`.
- Do not edit `convex/_generated/` or `convex/seedFAQ.ts`.
- Do not touch `cubie_backend/` unless explicitly asked — it is a separate service with its own docs.
- Do not weaken `tsconfig.json` or disable lint rules to make something pass.
- Do not commit or push unless asked.
- Do not add npm scripts, CI, or tooling silently — propose it first.
- Do not use the terminal for anything outside §14.

## 14. Terminal use (AI agents)

**The terminal is for compilation, verification, and running the app. Nothing else.**

Reading and editing files is what the file tools are for. Shelling out to inspect the repo is slower, noisier, burns the user's time and tokens, and risks side effects on a working tree that may have uncommitted changes.

**Allowed:**

| Purpose | Command |
|---|---|
| Typecheck | `npm run typecheck` |
| Tests | `npm test`, or a part: `npm run test:unit`, `test:convex`, `test:api`, `test:e2e` |
| Build | `npm run build` |
| Run the app | `npm run dev` |
| Convex backend | `npx convex dev` / `npx convex deploy` (deploy only when explicitly asked) |
| Install a dependency | `npm install <pkg>` — only after the addition is agreed per §12 |
| Read-only git status | `git status`, `git diff`, `git log` |

**Not allowed without being asked:**

- Exploratory shell commands to read, search, or list files — use the Read, Glob, and Grep tools instead. No `cat`, `ls`, `find`, `grep`, `head`, `tail`, `type`, `Get-Content`, `Get-ChildItem`, `Select-String`.
- Anything that writes to the filesystem from the shell — no `echo >`, `Set-Content`, `Out-File`, `mkdir`, `rm`, `mv`, `cp`. Use the Write and Edit tools.
- Any git command that changes state: `commit`, `push`, `add`, `checkout`, `reset`, `stash`, `rebase`, `merge`, branch creation or deletion.
- Package or environment changes: `npm uninstall`, `npm update`, `npx` codemods, global installs, `nvm`.
- Anything touching production: Convex deploys, Vercel CLI, database writes, sending real emails or push notifications.
- Long-running or interactive processes left in the foreground.
- Reading `.env.local` or any file containing secrets.

If a task seems to need a command outside this list, **ask first and say why**. One well-chosen command beats five exploratory ones.

## 15. Verification before calling it done

1. `npm run typecheck` — must be clean.
2. `npm test` — must pass. This runs the Vitest unit, API, security and Convex tests. New logic and every bug fix come with a test.
3. `npm run build` — must succeed.
4. `npm run test:e2e` when a user flow changed. Offline behaviour only works in the production build: set `PLAYWRIGHT_SERVER=production` (see [OfflinePWA.md](./OfflinePWA.md)).
5. Run it: `npm run dev`, exercise the actual flow, including the failure paths.
6. Visual check per [Design.md](./Design.md) §10 — both themes × all five color schemes, mobile and desktop widths.
7. Keyboard-only pass on anything interactive.

CI ([.github/workflows/test.yml](../.github/workflows/test.yml)) runs the typecheck, the Vitest tests, and Playwright against the production build on every pull request. There is no lint script (see §16), so lint problems are still yours to catch.

## 16. Known gaps — debt, not precedent

The codebase contains patterns that violate the rules above. They are listed here so you recognize them as debt and **do not copy them**. Fix them when you are already in the file; do not launch an unrequested cleanup sweep.

| Gap | What to do instead |
|---|---|
| No ESLint or Prettier config (`eslint-config-next` is installed but unused) | §5 — write lint-clean code by hand. Match surrounding formatting. Propose tooling rather than adding it unannounced |
| Some `outline-none` uses — the Tailwind v3 spelling, superseded by `outline-hidden` in v4 | §5. Use `outline-hidden` in new code; convert the file you're already in, not the whole repo |
| More than 100 raw `console.error` calls and about 20 `console.log` calls, many with no user-facing state | §9 and §10. Use `lib/logger.ts` and tell the user; convert the file you're already in |
| A dozen or so empty `catch {}` blocks, mostly around `localStorage` and audio | §9. Add the reason, or handle the failure |
| About 90 `: any` annotations and 30 `as any` casts, heaviest in the admin dashboards, push notifications and solve import | Type new code properly; tighten what you touch |
| Admin dashboards collect whole tables to compute totals | §7. Use an index, a limit or a stored aggregate in new code |
| Many Convex functions take a `userId` argument next to `ctx.auth` | §11 — always check it with `requireMatchingUser`; leave it out of new functions |
| Cubie's modals (`components/cubie/`) and `GoalCelebration` are hand-built, without the shared dialog role, focus handling and, in most cases, Escape | Every **new** modal uses `Modal` from `components/ui` and follows [Design.md](./Design.md) §6 in full |
| `components/admin/AdminAlgorithms.tsx` only re-exports `components/admin/algorithms/AdminAlgorithms.tsx` | Edit the one in `algorithms/` |
| Two chart libraries: most charts still use `chart.js`, newer ones use `recharts` | Use `recharts` for new charts |
