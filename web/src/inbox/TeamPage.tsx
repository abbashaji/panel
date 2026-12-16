import { useState } from "react";
import { CONSTANT_PROMPT } from "../../../src/prompt";
import { failure, ownerPost, thrown, type Answer } from "./api";
import { btnClass, btnStyle, fieldClass, fieldStyle, KeyField, muted, Section, type Notify } from "./ui";

interface Invite {
  id: string;
  name: string;
  repos: string[];
  state: string;
  expiresAt: string | number;
}

interface Props {
  repo: string;
  adminKey: string;
  onBadKey(): void;
  notify: Notify;
}

export default function TeamPage({ repo, adminKey, onBadKey, notify }: Props) {
  const [name, setName] = useState("");
  const [repos, setRepos] = useState(repo);
  const [createKey, setCreateKey] = useState("");
  const [token, setToken] = useState("");
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [revoking, setRevoking] = useState("");
  const [revokeKey, setRevokeKey] = useState("");
  const [busy, setBusy] = useState(false);

  async function invite(body: Record<string, unknown>, done: (a: Answer) => void, fromMemory = false) {
    setBusy(true);
    try {
      const a = await ownerPost("/invites", body);
      if (a.ok) done(a);
      else {
        if (fromMemory && a.status === 403) onBadKey();
        notify(failure(a), "error");
      }
    } catch (e) {
      notify(thrown(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const list = () => invite({ action: "list", admin_key: adminKey }, (a) => setInvites(Array.isArray(a.data.invites) ? (a.data.invites as Invite[]) : []), true);
  const repoList = repos.split(/[\s,]+/).filter(Boolean);

  function create() {
    const typed = createKey;
    setCreateKey("");
    setToken("");
    void invite({ action: "create", name: name.trim(), repos: repoList, admin_key: typed }, (a) => {
      setToken(String(a.data.token ?? ""));
      setName("");
      setInvites(null);
    });
  }

  function revoke(id: string) {
    const typed = revokeKey;
    setRevokeKey("");
    void invite({ action: "revoke", id, admin_key: typed }, () => {
      setRevoking("");
      setInvites((l) => l?.map((i) => (i.id === id ? { ...i, state: "revoked" } : i)) ?? null);
      notify("Invite revoked.", "success");
    });
  }

  const startLink = `${window.location.origin}/go/${repo}`;

  return (
    <>
      <Section title="Start link">
        <p className="m-0 text-[12px]">Paste this prompt once into the project instructions:</p>
        <code className="mono block break-all" data-testid="constant-prompt">{CONSTANT_PROMPT}</code>
        <p className="m-0 mt-2 text-[12px]">Start link for {repo}:</p>
        <code className="mono block break-all" data-testid="start-link">{startLink}</code>
      </Section>
      <Section title="Create invite">
        <label className="block text-[12px]">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} style={fieldStyle} />
        </label>
        <label className="block text-[12px]">
          Repos (owner/name, separated by spaces or commas)
          <input value={repos} onChange={(e) => setRepos(e.target.value)} className={fieldClass} style={fieldStyle} />
        </label>
        <KeyField label="Admin key to create (typed every time)" value={createKey} onChange={setCreateKey} />
        <button type="button" className={`${btnClass} mt-2`} style={btnStyle} disabled={busy || !createKey || !name.trim() || repoList.length === 0} onClick={create}>
          Create invite
        </button>
        {token && (
          <div role="status" className="mt-2 text-[12px]">
            Copy this token now. It is shown only once.
            <code className="mono block break-all">{token}</code>
            <button type="button" className={`${btnClass} mt-1`} style={btnStyle} onClick={() => setToken("")}>
              Done
            </button>
          </div>
        )}
      </Section>
      <Section title="Invites">
        <button type="button" className={btnClass} style={btnStyle} disabled={busy || !adminKey} onClick={() => void list()}>
          Show invites
        </button>
        {invites?.length === 0 && <p style={muted}>No invites.</p>}
        <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0 text-[12.5px]">
          {invites?.map((i) => (
            <li key={i.id} aria-label={i.name}>
              <b>{i.name}</b> {i.state} <span style={muted}>{i.repos.join(", ")}</span>{" "}
              {i.state !== "revoked" && i.state !== "expired" && (
                <button type="button" className={btnClass} style={btnStyle} onClick={() => { setRevoking(i.id); setRevokeKey(""); }}>
                  Revoke
                </button>
              )}
              {revoking === i.id && i.state !== "revoked" && (
                <div className="mt-1">
                  <KeyField label="Admin key to revoke (typed every time)" value={revokeKey} onChange={setRevokeKey} />
                  <button type="button" className={`${btnClass} mt-1`} style={btnStyle} disabled={busy || !revokeKey} onClick={() => revoke(i.id)}>
                    Confirm revoke
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
