// invites.ts: per-teammate invites (decision OD-7). Only the sha-256 of a token is stored.
// Writes happen only on create, redeem and revoke. KV has no compare-and-set, so single use holds
// for sequential redemptions; two redemptions racing on the same token are not serialised here.
import type { Grant } from "./auth.ts";

export type InviteStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<unknown>;
  list(opts: { prefix: string; cursor?: string }): Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
};

export type InviteState = "open" | "redeemed" | "revoked" | "expired";
export type InviteInfo = { id: string; name: string; repos: string[]; state: InviteState; expiresAt: number };
type Stored = { name: string; repos: string[]; expiresAt: number; state: "open" | "redeemed" | "revoked" };

export const DEFAULT_EXPIRY_DAYS = 7;
const PREFIX = "invite:";
const DAY_MS = 86_400_000;

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));

export function createInvites(kv: InviteStore, now: () => number = Date.now) {
  async function load(id: string): Promise<Stored | null> {
    const raw = await kv.get(PREFIX + id);
    return raw === null ? null : (JSON.parse(raw) as Stored);
  }
  const stateOf = (s: Stored): InviteState => (s.state === "open" && now() >= s.expiresAt ? "expired" : s.state);

  return {
    /** expires: lifetime in days. Returns the token; it cannot be read back later. */
    async createInvite(name: string, repos: string[], expires: number = DEFAULT_EXPIRY_DAYS): Promise<string> {
      const who = name.trim();
      if (!who || who.toLowerCase() === "owner") throw new Error("invalid invite name");
      if (repos.length === 0 || !repos.every((r) => /^[^/*\s]+\/[^/*\s]+$/.test(r))) throw new Error("invalid invite repos");
      if (!Number.isFinite(expires) || expires <= 0) throw new Error("invalid invite expiry");
      const token = hex(crypto.getRandomValues(new Uint8Array(32)));
      const rec: Stored = { name: who, repos: [...repos], expiresAt: now() + expires * DAY_MS, state: "open" };
      await kv.put(PREFIX + (await sha256(token)), JSON.stringify(rec));
      return token;
    },

    async redeemInvite(token: string): Promise<Grant> {
      const id = await sha256(token);
      const rec = await load(id);
      if (!rec) throw new Error("unknown invite");
      const state = stateOf(rec);
      if (state !== "open") throw new Error(`invite is ${state}`);
      await kv.put(PREFIX + id, JSON.stringify({ ...rec, state: "redeemed" }));
      return { name: rec.name, repos: rec.repos };
    },

    /** id comes from listInvites. Stops future redemption; false if unknown or not open. */
    async revokeInvite(id: string): Promise<boolean> {
      const rec = await load(id);
      if (!rec || stateOf(rec) !== "open") return false;
      await kv.put(PREFIX + id, JSON.stringify({ ...rec, state: "revoked" }));
      return true;
    },

    async listInvites(): Promise<InviteInfo[]> {
      const out: InviteInfo[] = [];
      let cursor: string | undefined;
      do {
        const page = await kv.list({ prefix: PREFIX, cursor });
        for (const k of page.keys) {
          const id = k.name.slice(PREFIX.length);
          const rec = await load(id);
          if (rec) out.push({ id, name: rec.name, repos: rec.repos, state: stateOf(rec), expiresAt: rec.expiresAt });
        }
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
      return out;
    },
  };
}
