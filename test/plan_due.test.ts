import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planDue, type PlanDueInput, type PlanDuePlan } from '../src/plan_due.ts';

function plan(p: Partial<PlanDuePlan> & { id: string; intent: string }): PlanDuePlan {
  return { continues: false, status: 'approved', cellIds: [], ...p };
}

function input(over: Partial<PlanDueInput>): PlanDueInput {
  return { acceptedIntentIds: [], plans: [], mergedCellIds: [], existingCellIds: [], ...over };
}

test('no accepted intents: nothing due', () => {
  assert.equal(planDue(input({})), null);
});

test('accepted intent without plan is due, ids start at 001', () => {
  assert.deepEqual(planDue(input({ acceptedIntentIds: ['I-001'] })), {
    planId: 'W-001',
    intent: 'I-001',
    firstCellId: 'C-001',
  });
});

test('rejected latest plan is due and passes its note on', () => {
  const r = planDue(input({
    acceptedIntentIds: ['I-001'],
    plans: [plan({ id: 'W-001', intent: 'I-001', status: 'rejected', cellIds: ['C-001', 'C-002'], rejectNote: 'too big' })],
  }));
  assert.deepEqual(r, { planId: 'W-002', intent: 'I-001', firstCellId: 'C-003', rejectNote: 'too big' });
});

test('rejected without a note has no rejectNote key', () => {
  const r = planDue(input({
    acceptedIntentIds: ['I-001'],
    plans: [plan({ id: 'W-001', intent: 'I-001', status: 'rejected' })],
  }));
  assert.ok(r && !('rejectNote' in r));
});

test('proposed latest plan is never due', () => {
  assert.equal(planDue(input({
    acceptedIntentIds: ['I-001'],
    plans: [plan({ id: 'W-001', intent: 'I-001', status: 'proposed', continues: true })],
  })), null);
});

test('approved continuing plan with all cells merged is due', () => {
  const r = planDue(input({
    acceptedIntentIds: ['I-001'],
    plans: [plan({ id: 'W-001', intent: 'I-001', continues: true, cellIds: ['C-001', 'C-002'] })],
    mergedCellIds: ['C-001', 'C-002'],
    existingCellIds: ['C-001', 'C-002'],
  }));
  assert.deepEqual(r, { planId: 'W-002', intent: 'I-001', firstCellId: 'C-003' });
});

test('approved continuing plan with an unmerged cell is not due', () => {
  assert.equal(planDue(input({
    acceptedIntentIds: ['I-001'],
    plans: [plan({ id: 'W-001', intent: 'I-001', continues: true, cellIds: ['C-001', 'C-002'] })],
    mergedCellIds: ['C-001'],
  })), null);
});

test('approved plan without continues is not due', () => {
  assert.equal(planDue(input({
    acceptedIntentIds: ['I-001'],
    plans: [plan({ id: 'W-001', intent: 'I-001', continues: false, cellIds: ['C-001'] })],
    mergedCellIds: ['C-001'],
  })), null);
});

test('only the latest plan of an intent counts', () => {
  assert.equal(planDue(input({
    acceptedIntentIds: ['I-001'],
    plans: [
      plan({ id: 'W-002', intent: 'I-001', status: 'proposed' }),
      plan({ id: 'W-001', intent: 'I-001', status: 'rejected' }),
    ],
  })), null);
});

test('several due intents: lowest intent id wins', () => {
  const r = planDue(input({ acceptedIntentIds: ['I-003', 'I-002'] }));
  assert.equal(r?.intent, 'I-002');
});

test('a not-due low intent is skipped for a due higher one', () => {
  const r = planDue(input({
    acceptedIntentIds: ['I-001', 'I-002'],
    plans: [plan({ id: 'W-001', intent: 'I-001', status: 'proposed' })],
  }));
  assert.deepEqual(r, { planId: 'W-002', intent: 'I-002', firstCellId: 'C-001' });
});

test('ids skip over everything already used, including plan cells and numeric ordering', () => {
  const r = planDue(input({
    acceptedIntentIds: ['I-001', 'I-010'],
    plans: [plan({ id: 'W-009', intent: 'I-001', status: 'proposed', cellIds: ['C-120'] })],
    existingCellIds: ['C-007', 'C-099'],
    mergedCellIds: ['C-007'],
  }));
  assert.deepEqual(r, { planId: 'W-010', intent: 'I-010', firstCellId: 'C-121' });
});

test('plans of intents that are not accepted are ignored for due, but reserve ids', () => {
  const r = planDue(input({
    acceptedIntentIds: ['I-001'],
    plans: [plan({ id: 'W-004', intent: 'I-009', status: 'proposed' })],
  }));
  assert.equal(r?.planId, 'W-005');
});
