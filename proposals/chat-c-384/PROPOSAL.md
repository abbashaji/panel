# Fewer red runs: clear failures, red-main check, planner advice, local testing trial

Final: yes

| id | title | depends on | outputs |
|---|---|---|---|
| C-384 | Test reporter that names every failing test | C-142, C-151, C-162, C-163, C-173, C-174, C-175, C-178, C-184, C-185, C-188 | scripts/test-reporter.mjs, test/test_reporter.test.ts |
| C-385 | cell_help reads the right runs to tell whether main is red | C-033, C-049, C-050, C-070, C-081, C-110, C-140, C-142, C-147, C-148, C-149, C-151, C-154, C-162, C-163, C-173, C-174, C-175, C-178, C-184, C-185, C-188, C-347 | src/selfheal.ts, test/selfheal_main.test.ts |
| C-386 | Tell planners to include the tests and copies a change breaks | C-001, C-034, C-052, C-061, C-076, C-109, C-113, C-114, C-142, C-147, C-148, C-149, C-151, C-153, C-154, C-162, C-163, C-173, C-174, C-175, C-178, C-184, C-185, C-188, C-300, C-310, C-347, C-349, C-35 | src/next_work_plan.ts, src/tools.ts, test/plan_advice.test.ts |
| C-387 | Trial: chats test their branch in their own sandbox |  | docs/v2/local-test-trial.md |
