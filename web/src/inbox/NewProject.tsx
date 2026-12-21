import { useState } from "react";
import { newProject, thrown } from "./api";
import { startPath } from "./genesis_model";
import { buildBody, counterText, ideaProblem, isValid, readResponse, repoProblem } from "./new_project_model";
import { btnClass, btnStyle, fieldClass, fieldStyle, muted, Section, type Notify } from "./ui";

/** The New project form. The admin key comes from the launcher's key field. */
export default function NewProject({ adminKey, onBadKey, notify }: { adminKey: string; onBadKey(): void; notify: Notify }) {
  const [repo, setRepo] = useState("");
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ repo: string; itemId: string } | null>(null);

  const valid = isValid(repo, idea);
  const hint = (repo.trim() ? repoProblem(repo) : null) ?? (idea ? ideaProblem(idea) : null);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const body = buildBody(repo, idea);
      const answer = await newProject(body, adminKey);
      const r = readResponse(answer);
      if (answer.status === 403) {
        onBadKey();
        setError("Wrong admin key.");
        notify("Wrong admin key.", "error");
      } else if (r.ok) {
        setCreated({ repo: body.repo, itemId: r.itemId });
        notify(`Created ${r.itemId} in ${body.repo}.`, "success");
      } else {
        setError(r.message);
        notify(r.message, "error");
      }
    } catch (e) {
      const m = thrown(e);
      setError(m);
      notify(m, "error");
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <Section title="Project started">
        <p className="m-0 text-[12.5px]">
          <span className="mono">{created.itemId}</span> is in {created.repo}. Start a chat to write the intent into a project.
        </p>
        <a href={startPath(created.repo)} target="_blank" rel="noreferrer" className={`${btnClass} mt-2 inline-block no-underline`} style={btnStyle}>
          Start
        </a>
        <button type="button" className={`${btnClass} ml-2 mt-2`} style={btnStyle} onClick={() => setCreated(null)}>
          New project
        </button>
      </Section>
    );
  }

  return (
    <Section title="New project">
      <p className="m-0 mb-2 text-[12px]" style={muted}>
        The empty repository must exist and be added to the token first.
      </p>
      <input aria-label="Repository" placeholder="owner/name" value={repo} onChange={(e) => setRepo(e.target.value)} className={`${fieldClass} mb-2`} style={fieldStyle} />
      <textarea aria-label="Idea" placeholder="Your idea, in a paragraph" rows={7} value={idea} onChange={(e) => setIdea(e.target.value)} className={fieldClass} style={fieldStyle} />
      <div className="mono mt-1 text-[11.5px]" style={muted}>
        {counterText(idea)}
      </div>
      {(error || hint) && (
        <div role="alert" className="mt-1 text-[12px]">
          {error || hint}
        </div>
      )}
      {!adminKey && (
        <div className="mt-1 text-[12px]" style={muted}>
          Enter the admin key above to create a project.
        </div>
      )}
      <button type="button" className={`${btnClass} mt-2`} style={btnStyle} disabled={busy || !valid || !adminKey} onClick={() => void submit()}>
        Create project
      </button>
    </Section>
  );
}
