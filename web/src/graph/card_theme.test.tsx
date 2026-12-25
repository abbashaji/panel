import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { STATUS_META } from '../core/status';
import type { PanelCell, PanelStatus } from '../core/types';
import { CellCard } from './CellCard';

afterEach(cleanup);

function renderCard(status: PanelStatus) {
  const cell: PanelCell = {
    id: 'C-001', title: 'Title', type: 'normal', priority: 0, status, critical: false, wave: 1,
    depends: [], blockedBy: [], directDependents: 0, transitiveDependents: 0,
    sha: { lock: null, tip: null, merged: null }, lease: null, attempts: 0, maxAttempts: 3,
    lastCommit: null, reservedBy: null, pr: null, allowedPaths: [], provides: [], inputs: [],
  };
  const data = { cell, owner: 'Ada', bottleneck: false, blocks: 0, selected: false, onAct: () => {} };
  const props = { data } as unknown as ComponentProps<typeof CellCard>;
  return render(
    <ReactFlowProvider>
      <CellCard {...props} />
    </ReactFlowProvider>,
  );
}

describe('CellCard text colors', () => {
  it.each(Object.keys(STATUS_META) as PanelStatus[])('themes the id, label and icon of %s', (status) => {
    renderCard(status);
    const expected = `var(--status-text-${status}, ${STATUS_META[status].color})`;
    const label = screen.getByText(STATUS_META[status].label).parentElement!;
    expect(screen.getByText('C-001').getAttribute('style')).toContain(`color: ${expected}`);
    expect(label.getAttribute('style')).toContain(`color: ${expected}`);
    const svg = label.querySelector('svg')!;
    expect([svg.getAttribute('fill'), svg.getAttribute('stroke')]).toContain('currentColor');
  });

  it('themes the clickable owner chip', () => {
    renderCard('running');
    expect(screen.getByRole('button', { name: /Open chat/ }).getAttribute('style')).toContain('color: var(--owner-text, #DDE6FF)');
  });

  it('defines --owner-text only in the light block, equal to --text there', () => {
    const css = readFileSync('src/theme.css', 'utf8');
    const light = css.match(/:root\[data-theme="light"\] \{([^}]*)\}/)![1];
    const value = (name: string) => light.match(new RegExp(`${name}: (#[0-9a-f]+);`))![1];
    expect(value('--owner-text')).toBe(value('--text'));
    expect(css.match(/--owner-text:/g)).toHaveLength(1);
  });
});
