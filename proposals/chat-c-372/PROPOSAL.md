# Panel UI/UX audit: nine fixes in ten cells

Final: yes

| id | title | depends on | outputs |
|---|---|---|---|
| C-372 | Show hidden characters when reviewing a proposal | C-007, C-012, C-013, C-040, C-042, C-045, C-138, C-155, C-180, C-354, C-356, C-364 | web/src/shell/PublishProposalDialog.tsx, web/src/shell/ProposalsCard.tsx, web/src/shell/hidden_chars.test.tsx |
| C-373 | Make the header fit 1366 px without squashing the repository name | C-007, C-012, C-013, C-019, C-029, C-036, C-040, C-042, C-043, C-045, C-101, C-111, C-121, C-155, C-180, C-355, C-356, C-360 | web/src/shell/Header.tsx, web/src/shell/RepoSwitcher.tsx, web/src/shell/StewardChip.tsx, web/src/shell/header_fit.test.tsx |
| C-374 | Release works when the inspector is hidden | C-004, C-006, C-011, C-012, C-013, C-015, C-024, C-031, C-040, C-042, C-045, C-055, C-080, C-138, C-155, C-180, C-356 | web/src/App.tsx, web/src/inspector/ReleaseHost.tsx, web/src/inspector/index.tsx, web/src/inspector/inspector.test.tsx, web/src/inspector/release_host.test.tsx |
| C-375 | Table and Timeline honour Critical path only and Hide merged | C-007, C-011, C-012, C-013, C-040, C-042, C-045, C-055, C-080, C-155, C-180, C-374 | web/src/table/index.tsx, web/src/table/Timeline.tsx, web/src/table/filters.test.tsx |
| C-376 | Center the graph on a cell picked from search | C-005, C-012, C-014, C-018, C-023, C-040, C-042, C-045, C-155, C-180 | web/src/graph/index.tsx, web/src/graph/center.test.tsx |
| C-377 | Show self-heal notes in cell details and Live activity | C-374, C-006, C-007, C-012, C-013, C-015, C-017, C-020, C-040, C-042, C-045, C-054, C-112, C-155, C-180 | web/src/inspector/index.tsx, web/src/shell/ActivityPanel.tsx, web/src/shell/heal_rows.test.tsx |
| C-378 | Light theme: readable sidebar, activity, settings and repository switcher | C-373, C-377, C-004, C-007, C-012, C-013, C-017, C-019, C-020, C-040, C-042, C-045, C-100, C-112, C-118, C-119, C-155, C-180, C-354, C-355 | web/src/theme.css, web/src/shell/Sidebar.tsx, web/src/shell/ActivityPanel.tsx, web/src/shell/Settings.tsx, web/src/shell/RepoSwitcher.tsx, web/src/shell/theme_text.test.ts |
| C-379 | Light theme: readable cell details and help text | C-378, C-004, C-006, C-010, C-012, C-015, C-024, C-031, C-032, C-040, C-042, C-045, C-054, C-066, C-072, C-097, C-101, C-116, C-121, C-155, C-180, C-354 | web/src/theme.css, web/src/inspector/CellDetails.tsx, web/src/inspector/parts.tsx, web/src/inspector/index.tsx, web/src/launch/AutoSendHelp.tsx, web/src/inspector/theme_text.test.ts |
| C-380 | Show cell details as a slide-over below 1024 px | C-374, C-004, C-011, C-012, C-013, C-040, C-042, C-045, C-055, C-080, C-138, C-155, C-180, C-356, C-375 | web/src/App.tsx, web/src/narrow.test.tsx |
| C-381 | Open the graph on unfinished work | C-376, C-005, C-012, C-014, C-018, C-023, C-040, C-042, C-045, C-155, C-180 | web/src/graph/index.tsx, web/src/graph/opening.test.tsx |
