import test from "node:test";
import assert from "node:assert/strict";
import { verified } from "../src/modules/auth/identity";
import { exchange, readSession, seconds } from "../src/modules/auth/session";
import {
  adminSchema,
  appOrigin,
  databaseSchema,
} from "../src/lib/config/schema";
import { publicSchema } from "../src/lib/config/public";
import { safeDestination } from "../src/lib/security/redirect";
import { limiter, sameSite } from "../src/lib/security/request";
import { memberFor } from "../src/modules/users/service";
const origin = "http://localhost:3000";
const identity = {
  uid: "google-id",
  email: "a@example.com",
  email_verified: true as const,
  firebase: { sign_in_provider: "google.com" as const },
  auth_time: Math.floor(Date.now() / 1000),
};
const request = (
  body: unknown = { idToken: "trusted" },
  headers: Record<string, string> = {},
) =>
  new Request(origin + "/api/v1/auth/session", {
    method: "POST",
    headers: {
      origin,
      "x-repodeck-request": "session",
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
const gateway = () => ({
  async verifyIdToken(token: string, revoked: boolean) {
    assert.equal(revoked, true);
    if (token !== "trusted") throw Error();
    return identity;
  },
  async createSessionCookie(token: string, opts: { expiresIn: number }) {
    assert.equal(token, "trusted");
    assert.equal(opts.expiresIn, seconds * 1000);
    return "signed";
  },
  async verifySessionCookie(cookie: string, revoked: boolean) {
    assert.equal(revoked, true);
    if (cookie !== "signed") throw Error();
    return identity;
  },
});
const options = {
  origin,
  gateway,
  allow: () => true,
  initialize: async (i: typeof identity) => {
    assert.equal(i.uid, identity.uid);
  },
};
test("recent Google ID creates session for verified UID only", async () => {
  assert.deepEqual(await exchange(request(), options), {
    status: 200,
    cookie: "signed",
  });
  assert.equal(
    (await exchange(request({ idToken: "trusted", uid: "other" }), options))
      .status,
    400,
  );
  assert.equal(
    (await exchange(request({ idToken: "bad" }), options)).status,
    401,
  );
  assert.equal(
    (await exchange(request({ idToken: "a".repeat(18000) }), options)).status,
    400,
  );
});
test("Firebase network failures return 503 without granting a session", async () => {
  const result = await exchange(request(), {
    ...options,
    gateway: () => ({
      ...gateway(),
      async verifyIdToken() {
        throw Error("connect EACCES");
      },
    }),
  });
  assert.deepEqual(result, { status: 503 });
});
test("reject stale, unverified, wrong provider and revoked identities", async () => {
  for (const i of [
    { ...identity, auth_time: 1 },
    { ...identity, email_verified: false },
    { ...identity, firebase: { sign_in_provider: "password" } },
  ])
    assert.equal(verified(i, true), null);
  for (const cookie of [undefined, "revoked", "expired"])
    assert.equal(await readSession(cookie, gateway), null);
  assert.equal((await readSession("signed", gateway))?.uid, identity.uid);
});
test("origin, CSRF header, content type and limits", async () => {
  for (const h of [
    { origin: "https://evil.example" },
    { "x-repodeck-request": "" },
    { "content-type": "text/plain" },
    { "sec-fetch-site": "cross-site" },
  ] as Record<string, string>[])
    assert.equal((await exchange(request(undefined, h), options)).status, 403);
  assert(!sameSite(request(), null));
  const allow = limiter(1);
  assert(allow(90000));
  assert(!allow(90001));
  assert(allow(150001));
  assert.equal(
    (await exchange(request(), { ...options, allow: () => false })).status,
    429,
  );
});
test("configuration fails closed without secrets or on mismatched IDs", async () => {
  assert(
    !adminSchema.safeParse({
      projectId: "one",
      publicId: "two",
      credentials: "x",
    }).success,
  );
  assert(
    !databaseSchema.safeParse({
      url: "https://example.supabase.co",
      key: "sb_publishable_test",
    }).success,
  );
  assert(!publicSchema.safeParse({}).success);
  assert.equal(appOrigin("http://example.com"), null);
  assert.equal(
    (
      await exchange(request(), {
        ...options,
        gateway: () => {
          throw Error("redact");
        },
      })
    ).status,
    503,
  );
});
test("only exact authorized page names survive redirects", () => {
  for (const p of ["/account", "/dashboard", "/playground"])
    assert.equal(safeDestination(p), p);
  for (const p of [
    "//evil.test",
    "javascript:bad",
    "https://example.com",
    "/%2Fhost",
    "/account?uid=x",
    "/account#x",
    "/playground/123",
    "/%252f",
    "/\\evil",
    ["/account"],
  ])
    assert.equal(safeDestination(p), "/dashboard");
});
test("database outage grants no fake balance, mismatched owner receives no data", async () => {
  const bad = async () => {
    throw Error("offline");
  };
  assert.equal(
    (await exchange(request(), { ...options, initialize: bad })).status,
    202,
  );
  for (const read of [
    bad,
    async () => ({
      firebase_uid: "other",
      display_name: "PRIVATE",
      avatar_url: null,
      email: "b@example.com",
      available_credits: 50,
    }),
  ]) {
    const m = await memberFor(identity, { initialize: bad, read });
    assert.equal(m.credits, null);
    assert.equal(m.email, identity.email);
    assert(m.unavailable);
  }
  const m = await memberFor(identity, {
    initialize: bad,
    read: async (uid) => ({
      firebase_uid: uid,
      email: identity.email,
      display_name: "Me",
      avatar_url: null,
      available_credits: 0,
    }),
  });
  assert.equal(m.credits, 0);
  assert(!m.unavailable);
});
