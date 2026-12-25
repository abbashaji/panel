# Plan box state colors, light-theme cell text, Open in Inbox from a waiting plan

Final: yes

| id | title | depends on | outputs |
|---|---|---|---|
| C-403 | Color the plan boxes by state | C-024, C-040, C-042, C-045, C-116, C-392, C-396 | web/src/plans/PlanRow.tsx, web/src/plans/plan_row.test.tsx, docs/panel-design.md |
| C-404 | Readable cell card text in the light theme | C-004, C-012, C-023, C-354, C-378, C-379 | web/src/graph/CellCard.tsx, web/src/theme.css, web/src/graph/card_theme.test.tsx |
| C-405 | Open the Inbox from a plan box that waits for approval | C-330, C-343, C-354, C-356, C-369, C-392, C-394, C-396, C-403 | web/src/plans/PlanRow.tsx, web/src/inbox/InboxLauncher.tsx, web/src/core/openInbox.ts, web/src/plans/open_inbox.test.tsx |
