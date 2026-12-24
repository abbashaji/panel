# Wave 5: project kit versions and one-click upgrade

Final: yes

| id | title | depends on | outputs |
|---|---|---|---|
| C-367 | List projects with their installed kit version | C-002, C-035, C-077, C-109, C-110, C-136, C-142, C-147, C-148, C-149, C-151, C-154, C-162, C-163, C-173, C-174, C-175, C-178, C-180, C-184, C-185, C-188, C-358, C-359 | src/panel/projects.ts, test/projects.test.ts |
| C-368 | Refuse a kit upgrade of the Panel's own repository | C-142, C-147, C-148, C-149, C-151, C-153, C-154, C-162, C-163, C-173, C-174, C-175, C-178, C-180, C-184, C-185, C-188, C-329 | src/panel/owner_routes.ts, test/upgrade_self.test.ts |
| C-369 | Add a Projects tab with an Upgrade button | C-012, C-040, C-042, C-045, C-155, C-180, C-190, C-330, C-343, C-354, C-356 | web/src/inbox/ProjectsPage.tsx, web/src/inbox/projects.test.tsx |
| C-370 | Test listing, upgrading and refusing through the panel router | C-142, C-151, C-162, C-163, C-173, C-174, C-175, C-178, C-184, C-185, C-188 | test/projects_flow.test.ts |
