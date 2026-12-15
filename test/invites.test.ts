import { test } from "node:test";
import assert from "node:assert/strict";
import { createInvites, type InviteStore } from "../src/invites.ts";

function setup() {
  const data = new Map<string, string>();
  let writes = 0;
  let t = 1_000_000;
  const kv: InviteStore = {
    get: async (k) => data.get(k) ?? null,
    put: async (k, v) => { writes++; data.set(k, v); },
    list: async ({ prefix }) => ({ keys: [...data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
  };
  return { data, inv: createInvites(kv, () => t), writes: () => writes, advance: (ms: number) => { t += ms; } };
}
const DAY = 86_400_000;

test("token is never stored or listed", async () => {
  const s = setup();
  const token = await s.inv.createInvite("sara", ["a/b"]);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify([...s.data]).includes(token));
  assert.ok(!JSON.stringify(await s.inv.listInvites()).includes(token));
});

test("single use", async () => {
  const s = setup();
  const token = await s.inv.createInvite("sara", ["a/b"]);
  assert.deepEqual(await s.inv.redeemInvite(token), { name: "sara", repos: ["a/b"] });
  await assert.rejects(s.inv.redeemInvite(token), /redeemed/);
  await assert.rejects(s.inv.redeemInvite("nope"), /unknown/);
});

test("expiry defaults to 7 days and can be set", async () => {
  const s = setup();
  const a = await s.inv.createInvite("sara", ["a/b"]);
  const b = await s.inv.createInvite("mina", ["a/b"], 1);
  s.advance(DAY);
  await assert.rejects(s.inv.redeemInvite(b), /expired/);
  s.advance(6 * DAY);
  await assert.rejects(s.inv.redeemInvite(a), /expired/);
});

test("revoke", async () => {
  const s = setup();
  const token = await s.inv.createInvite("sara", ["a/b"]);
  const [i] = await s.inv.listInvites();
  assert.equal(i.state, "open");
  assert.equal(await s.inv.revokeInvite(i.id), true);
  assert.equal((await s.inv.listInvites())[0].state, "revoked");
  await assert.rejects(s.inv.redeemInvite(token), /revoked/);
  assert.equal(await s.inv.revokeInvite("missing"), false);
});

test("only create, redeem and revoke write", async () => {
  const s = setup();
  const token = await s.inv.createInvite("sara", ["a/b"]);
  assert.equal(s.writes(), 1);
  await s.inv.listInvites();
  assert.equal(s.writes(), 1);
  await s.inv.redeemInvite(token);
  assert.equal(s.writes(), 2);
  await assert.rejects(s.inv.redeemInvite(token));
  assert.equal(s.writes(), 2);
});

test("invalid invites are refused", async () => {
  const s = setup();
  await assert.rejects(s.inv.createInvite("owner", ["a/b"]));
  await assert.rejects(s.inv.createInvite("sara", ["*"]));
  await assert.rejects(s.inv.createInvite("sara", []));
  await assert.rejects(s.inv.createInvite("sara", ["a/b"], 0));
  assert.equal(s.writes(), 0);
});
