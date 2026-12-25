# Test locally before preflight, no submit on red preflight, readable web test failures

Final: yes

| id | title | depends on | outputs |
|---|---|---|---|
| C-401 | Task chats test in their own sandbox and never submit on a red preflight | C-034, C-052, C-061, C-076, C-114, C-142, C-147, C-148, C-149, C-151, C-154, C-162, C-163, C-173, C-174, C-175, C-178, C-184, C-185, C-188 | src/protocol.ts, test/protocol_local_test.test.ts |
| C-402 | Web test failures name the failing test | C-004, C-142, C-151, C-162, C-163, C-173, C-174, C-175, C-178, C-184, C-185, C-188 | web/test-reporter.ts, web/vite.config.ts, test/web_reporter.test.ts |
