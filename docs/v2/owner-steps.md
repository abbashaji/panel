# Panel v2: owner steps

Things only the owner can do, because cells cannot write protected files and no chat holds an admin key. In rough order.

1. **Rotate the admin key.** The previous key was pasted into chats and still worked on 2026-12-11. Generate a new `ADMIN_TOKEN`, update the Worker secret, and do not paste it into any chat again.
2. **Confirm the decisions (optional but recommended).** Append one line per decision to `docs/decisions.md` (the file is owner-only). Suggested text: `2026-12-11 Panel v2 decisions OD-1..OD-7 are accepted as written in docs/v2/decisions.md.` This makes them official; `docs/v2/decisions.md` stays the detail.
3. **Start the cells.** Wave A is C-122 (done by the planning chat) then C-123 to C-129, mostly a chain. Use the panel's Start buttons. Run one or two chats at a time; the chain is sequential except C-126.
4. **Phase 0 cutover** (rehearsed and tested): apply `phase0-cutover.patch` with `cutover.sh`, which commits, creates and pushes the tag `gate`, then pushes `main`. Read the amendments at the top of `docs/v2/cutover-phase0.md` first. Verify with one small cell. Rollback is a revert plus deleting the tag; `v1.0.0` is the fallback. To promote later gate changes move the tag as described there.
5. **Release.** After the cutover run the tests locally and `bash scripts/release.sh` from a tagged commit (`v1.1.0`). The Worker runtime does not change in phase 0, so this is low risk.
6. **Before phase 1:** create a staging Worker (own name, own KV namespace and Durable Object binding, own secrets) so authentication changes can be tried without touching production.
7. **Plan the next wave** with `docs/v2/planner-prompt.md` once the previous phase is merged and released.
