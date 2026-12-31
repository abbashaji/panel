# Findings from the koocheh runs: longer feedback, visible error lines, replaced-cell overlap, preflight wording

Final: yes

| id | title | depends on | outputs |
|---|---|---|---|
| C-406 | Feedback keeps up to 1500 characters and marks a cut | C-073, C-114, C-142, C-147, C-151, C-162, C-163, C-173, C-174, C-178, C-184, C-185, C-188, C-310, C-389 | src/signal.ts, test/signal.test.ts |
| C-407 | Gate results keep error lines that the tail would drop | C-124, C-127, C-128, C-142, C-144, C-151, C-162, C-163, C-172, C-173, C-174, C-178, C-184, C-185, C-188 | engine/gate_core.ts, test/gate_excerpt.test.ts |
| C-408 | Replaced cells take no part in the path overlap check | C-142, C-147, C-151, C-160, C-162, C-163, C-173, C-174, C-178, C-184, C-185, C-188 | src/plan.ts, test/plan_replaced_overlap.test.ts |
| C-409 | No submit during a running preflight; tell the Steward how to read a cell file | C-034, C-061, C-076, C-114, C-142, C-147, C-151, C-162, C-163, C-173, C-174, C-178, C-184, C-185, C-188, C-401 | src/protocol.ts, test/protocol_local_test.test.ts |
