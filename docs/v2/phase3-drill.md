# Phase 3 drill (owner, live)

Run after `owner-steps-phase3.md`. It uses the real panel, real GitHub and a fresh chat. Stop at the first failure and write down what you saw.

Done when (design brief section 8): from a hand-written intent a fresh chat produces a valid plan; Approve publishes it; the next plan appears when the wave merges; a plan assuming an unaccepted decision is refused.

## A. Intent to plan
1. In a scratch project, write `intents/I-001.md` by hand (front matter `id`, `kind: intent`, `title`, then the text) and commit it.
2. In the panel inbox, Approve the intent. Expect an `approvals/A-NNNN.yaml` record.
3. Expect the panel to show a plan as due for I-001.
4. Open a fresh chat with the one-line prompt. Expect it to be given planning work, not a build cell.
5. Expect the chat to open a PR from `plan/W-001` titled `plan(W-001): ...` that changes only `plans/W-001.yaml`.
6. Expect the plan gate check to run and pass, and the PR to merge.

## B. Approve
1. The inbox shows the plan with every cell, path and command in full. Read them.
2. Approve. The panel asks for the admin key again; enter it.
3. Expect `cells/C-NNN.yaml` files and the plan's approval record in one commit on `main`.

## C. Rolling waves
1. Let the wave's cells run and merge.
2. Expect the inbox to say the next plan is due after W-001.

## D. Refusal
1. Propose a plan whose `assumes:` lists a decision that is not accepted.
2. Expect the plan gate to fail the PR, and Approve to refuse with `invalid_artifact`.

## Record
Write each result (pass, fail, what you saw) in `docs/v2/phase3-report.md` under Drill results.
