# Trial: chats test their branch in their own sandbox

For the owner. Question: does testing before `submit_cell` get more tasks through the gate the first time, without slowing them down?

This is a trial only. No protocol text or code changes. `BLUEPRINT.md` says chats never run scripts or git commands, so the exception below holds only in a chat where you paste it.

**Limit:** it works only for repositories the sandbox can fetch without a secret (in practice, public ones). Never paste a token, password or key into a chat.

## 1. Paste this into a task chat

Paste it with your usual prompt, when you start the chat.

```
Trial, for this task only: you may run git (fetch only) and the acceptance commands in your own sandbox. This is an exception to the rule that chats never run scripts or git commands. Everything else in BLUEPRINT.md still applies.

1. Commit with apply_changes as usual. The sandbox is only for testing: never commit or push from it.
2. After apply_changes, clone branch cell/C-NNN (your cell id) of the repository over public HTTPS, without any token. After later commits, pull again and check that the branch tip matches the sha from your last apply_changes.
3. Install the dependencies.
4. Run the cell's acceptance commands exactly as written. Do not edit, shorten or skip them.
5. Read only the failures. Fix them inside allowed_paths with apply_changes, pull and run again.
6. When all the commands pass, call submit_cell.
7. Use preflight instead if you cannot run code, cannot reach the repository, or a command needs a tool your sandbox lacks (for example dotnet). Do not ask for a token.
8. The gate is the only verdict. A local pass does not mean the cell passed.
9. In your final reply, state: whether the first gate run was green, how many preflights you used, and roughly how long the task took.
```

## 2. Results: five tasks

The first gate run is the first run started by `submit_cell`. A `preflight` does not count as it.

| Cell | Green at first gate run (yes/no) | Preflights used | Rough time | Notes |
|---|---|---|---|---|
|  |  |  |  |  |
|  |  |  |  |  |
|  |  |  |  |  |
|  |  |  |  |  |
|  |  |  |  |  |

In Notes, say if the chat could not test locally and why.

## 3. Decision

Keep it if most tasks (at least three of the five) pass the gate the first time and are not noticeably slower than usual. Otherwise drop it: stop pasting the instruction. There is nothing to undo.
