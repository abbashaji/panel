import { test } from 'node:test';
import assert from 'node:assert/strict';
import { genesisDue } from '../src/genesis_due.ts';

test('due with I-001 when there are no intents and no cells', () => {
  assert.deepEqual(genesisDue({ intents: [], existingCellIds: [] }), { intentId: 'I-001' });
});

test('not due when an intent is accepted', () => {
  const intents = [{ id: 'I-001', status: 'accepted' as const }];
  assert.equal(genesisDue({ intents, existingCellIds: [] }), null);
});

test('not due when cells exist', () => {
  assert.equal(genesisDue({ intents: [], existingCellIds: ['C-001'] }), null);
});

test('not due when an intent is waiting for approval', () => {
  const intents = [
    { id: 'I-001', status: 'rejected' as const, rejectNote: 'too vague' },
    { id: 'I-002', status: 'proposed' as const },
  ];
  assert.equal(genesisDue({ intents, existingCellIds: [] }), null);
});

test('due again after a rejection, with the next id and the note', () => {
  const intents = [{ id: 'I-001', status: 'rejected' as const, rejectNote: 'too vague' }];
  assert.deepEqual(genesisDue({ intents, existingCellIds: [] }), {
    intentId: 'I-002',
    rejectNote: 'too vague',
  });
});

test('uses the highest rejected id, compared by number', () => {
  const intents = [
    { id: 'I-1000', status: 'rejected' as const, rejectNote: 'newest' },
    { id: 'I-999', status: 'rejected' as const, rejectNote: 'older' },
  ];
  assert.deepEqual(genesisDue({ intents, existingCellIds: [] }), {
    intentId: 'I-1001',
    rejectNote: 'newest',
  });
});

test('a rejection without a note returns no rejectNote', () => {
  const intents = [{ id: 'I-001', status: 'rejected' as const }];
  assert.deepEqual(genesisDue({ intents, existingCellIds: [] }), { intentId: 'I-002' });
});
