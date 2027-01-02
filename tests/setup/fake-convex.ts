import type { Page, WebSocketRoute } from "@playwright/test";

/**
 * A stand-in for the Convex backend in browser tests, which have none. It
 * speaks enough of the sync protocol for live queries, mutations and actions
 * to work, answered by the functions a test passes in. Anything else a page
 * asks for is null, as if it were empty.
 */

type Args = Record<string, unknown>;
type Handlers = Record<string, (args: Args) => unknown>;

interface ClientMessage {
  type: string;
  baseVersion?: number;
  newVersion?: number;
  tokenType?: string;
  requestId?: number;
  udfPath?: string;
  args?: Args[];
  modifications?: Array<{ type: "Add" | "Remove"; queryId: number; udfPath: string; args: Args[] }>;
}

export interface FakeCall {
  path: string;
  args: Args;
}

export interface FakeConvex {
  /** Every mutation and action so far, in order. */
  calls: FakeCall[];
  argsOf: (path: string) => Args[];
}

const DEFAULT_QUERIES: Handlers = {
  "featureLabels:getActiveLabels": () => [],
  "feedbackForms:getActiveForms": () => [],
  "feedbackForms:getMyPromptState": () => ({}),
  "trainerViews:getReviewNotifications": () => [],
  "notifications:list": () => [],
};

/** Timestamps travel as base64 of a little-endian 64-bit integer. */
function encodeTs(ts: number): string {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(ts));
  return bytes.toString("base64");
}

/** A token the client can read; nothing here checks its signature. */
function fakeToken(): string {
  const now = Math.floor(Date.now() / 1000);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part({ iat: now, exp: now + 3600 })}.fake`;
}

export async function installFakeConvex(
  page: Page,
  { queries = {}, writes = {} }: { queries?: Handlers; writes?: Handlers } = {},
): Promise<FakeConvex> {
  const calls: FakeCall[] = [];
  const answers = { ...DEFAULT_QUERIES, ...queries };

  await page.route("**/api/auth/convex-token", (route) =>
    route.fulfill({ json: { token: fakeToken() } }),
  );

  await page.routeWebSocket(/\/api\/[\d.]+[^/]*\/sync/, (socket: WebSocketRoute) => {
    const active = new Map<number, { path: string; args: Args }>();
    let version = { querySet: 0, identity: 0, ts: 0 };

    const transition = (next: Partial<typeof version>) => {
      const end = { ...version, ...next, ts: version.ts + 1 };
      const wire = (v: typeof version) => ({ ...v, ts: encodeTs(v.ts) });
      socket.send(
        JSON.stringify({
          type: "Transition",
          startVersion: wire(version),
          endVersion: wire(end),
          modifications: [...active].map(([queryId, { path, args }]) => ({
            type: "QueryUpdated",
            queryId,
            value: answers[path]?.(args) ?? null,
            logLines: [],
            journal: null,
          })),
        }),
      );
      version = end;
    };

    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw)) as ClientMessage;
      switch (message.type) {
        case "Authenticate":
          transition({ identity: (message.baseVersion ?? 0) + 1 });
          break;
        case "ModifyQuerySet":
          for (const change of message.modifications ?? []) {
            if (change.type === "Remove") active.delete(change.queryId);
            else active.set(change.queryId, { path: change.udfPath, args: change.args[0] ?? {} });
          }
          transition({ querySet: message.newVersion });
          break;
        case "Mutation":
        case "Action": {
          const path = message.udfPath ?? "";
          const args = message.args?.[0] ?? {};
          calls.push({ path, args });
          socket.send(
            JSON.stringify({
              type: `${message.type}Response`,
              requestId: message.requestId,
              success: true,
              result: writes[path]?.(args) ?? null,
              ts: encodeTs(version.ts + 1),
              logLines: [],
            }),
          );
          // A mutation settles once the queries reflect it.
          if (message.type === "Mutation") transition({});
          break;
        }
      }
    });
  });

  return { calls, argsOf: (path) => calls.filter((c) => c.path === path).map((c) => c.args) };
}
