# Phase 1 manual drill (owner)

Proves the phase 1 'Done when' of section 8 in `docs/v2/design-brief.md` on the staging Worker, as the owner.
The automated part is `test/phase1_drill.test.ts`; these checks need a browser and a second person.
Fill the Result column with PASS or FAIL, the date and a note. A FAIL from a product defect goes to feedback; the pass criteria are not edited to fit.

| # | Check | Steps | Pass criteria | Result |
|---|---|---|---|---|
| 1 | One click accept | Merge a proposed decision file under `decisions/`. Open the panel Inbox. Click Approve once. | The Inbox shows the decision with one Approve action. After one click and no other input, one commit adds `approvals/A-NNNN.yaml` naming that path and its blob sha, and the decision shows as accepted. | |
| 2 | Accepted decision is protected | Open a pull request that edits the accepted decision file. | The gate fails the PR with 'approved file changed' naming the file and the approval id. | |
| 3 | Approval records are owner-only | Open a pull request that adds or edits a file under `approvals/`. | The gate fails the PR with 'approval records are owner-only'. | |
| 4 | Edit un-accepts | Change the accepted decision on main as the owner. | The status view no longer lists it as accepted until it is approved again. | |
| 5 | No admin key in connector tools | In a fresh chat, open the connector's tool list. | No tool asks for an `admin_key` and no description mentions one. | |
| 6 | Teammate signs in | Create an invite for a teammate with her name and one repo in the panel. Send her the token. She enters it once on the connector sign-in page. | Her connector sign-in succeeds on the first try. Her grant shows her name, not `owner`, and the one repo. | |
| 7 | Scope holds | As the teammate, ask a chat to work on a repo that is not in her invite. | The connector refuses the repo. | |
| 8 | Invite is single use | The teammate or the owner tries the same token a second time. | The second sign-in is refused. | |
