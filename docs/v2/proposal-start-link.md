# Proposal: should the start link select the repo?

Status: **proposal, not decided.** No code changes with this file.

## Problem
`/go/<owner>/<name>` validates the repo name, then redirects to `claude.ai/new?q=Call next_work and follow it.` The name is dropped (`docs/v2/phase2-report.md`, known issues).

- A bookmark for repo A can claim work in repo B. The link promises a choice it does not make.
- Which repo is claimed depends on the grant and on `next_work`.
- The design brief wants `next_work` to schedule across every repo in the grant. The phase 2 report says this was not verified; the tests it read use one default repo.
- `next_work` takes no arguments. A repo named in the prompt has no `next_work` parameter to go into.

The rule at stake (design brief 4.11): **the prompt is a constant.** Project, role, kind of work and context are returned by `next_work`. The constant lives in `src/prompt.ts` so every route reads one value.

## Options
Costs are rough estimates, not measured. `src/auth.ts` and the `next_work` code were not read for this proposal.

### A. Leave it as it is
The link stays a shortcut to 'start work'. The repo segment is validated and ignored.

- **Constant-prompt rule:** kept in full.
- **Cost:** none for code. A line in the owner docs or Team page should say the link does not select a repo.
- **Drawback:** the URL stays misleading, and a teammate with several repos cannot choose.

### B. Add the repo to the redirected prompt
Redirect with something like `Call next_work for <owner>/<name> and follow it.`

- **Constant-prompt rule:** **broken.** The project is exactly what 4.11 says `next_work` returns. The rule would have to be amended to 'a constant template with one validated repo slot', and the start link would differ from project instructions and the other routes.
- **Cost:** small to medium. `next_work` needs an optional repo argument checked against the grant (or the prompt must use the `next_cell` alias, which takes arguments). Change the route and `test/entry_routes.test.ts`, which now asserts that the prompt is the only query and is unchanged. Re-run the drill (at least 19 of 20 fresh chats claim on the first turn).
- **Risk:** anyone can write a link, so text from a URL reaches the prompt. The current name check limits the characters but still allows words joined by `-`, `_` or `.`. The model may also ignore the repo, so selection is not guaranteed.

### C. Remember the choice on the server
Opening the link stores a preferred repo that the next `next_work` call uses.

- **Constant-prompt rule:** kept.
- **Cost:** high. The route now works with no secret, KV or GitHub access. It would need to know who is asking (a sign-in or signed link) and write state, against the brief's 'no new per-request writes' goal. A GET that changes state can be triggered by a link preview or a third party, and two open tabs can cross.

### D. Remove the repo from the link
Serve `/go` with no repo. Redirect or retire the two-segment form.

- **Constant-prompt rule:** kept.
- **Cost:** small. Route, tests, and the 4.11 text that says `/go/<repo>`. Existing bookmarks keep working if the old form still redirects.
- **Drawback:** gives up per-repo links.

## Recommendation (a recommendation, not a decision)
**A now**, with the one-line note that the link does not select a repo. Then verify or plan cross-repo scheduling, because 4.11 puts that choice inside `next_work`.

If teammates really must pick a repo per bookmark, take **B** deliberately: amend 4.11 first, have `next_work` enforce the grant on the repo argument, and run the drill on the new prompt. C costs too much for this need. D is the better clean-up if per-repo bookmarks are never going to matter.

## Question for the owner
**Must a teammate be able to choose the repo from the start link, even if that means changing the rule that the prompt is a constant?**

- **No:** A (or D, to drop the repo from the URL).
- **Yes:** B, with 4.11 amended.
