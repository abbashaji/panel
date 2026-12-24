import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelCell } from '../core/types';
import GraphView from './index';
import { NODE_H, NODE_W, layoutCells } from './layout';

// jsdom lacks what React Flow measures with.
class RO {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as any).ResizeObserver ??= RO;
(globalThis as any).DOMMatrixReadOnly ??= class {
  m22 = 1;
  constructor(_t?: string) {}
};

const h = vi.hoisted(() => {
  const view = { x: 0, y: 0, zoom: 0.5 };
  const rf = { getViewport: () => view, getZoom: () => view.zoom, setCenter: vi.fn(), fitView: vi.fn() };
  const panel = {
    state: { cells: [] as unknown[], bottleneck: null },
    repo: 'demo/panel',
    selection: [] as string[],
    search: '',
    statusFilter: [] as string[],
    criticalOnly: false,
    hideMerged: false,
    theme: 'dark',
    launcher: { owner: (_id: string): string | null => null, start: vi.fn(), open: vi.fn() },
    actions: { requestRelease: vi.fn() },
    select: vi.fn(),
    clearSelection: vi.fn(),
    moveSelection: vi.fn(),
  };
  return { panel, rf, view };
});

vi.mock('../core/store', async (orig) => {
  const real = await orig<typeof import('../core/store')>();
  return { ...real, usePanel: () => h.panel };
});

vi.mock('@xyflow/react', async (orig) => {
  const real = await orig<typeof import('@xyflow/react')>();
  return { ...real, useReactFlow: () => h.rf };
});

const cell: PanelCell = {
  id: 'A',
  title: 'Cell A',
  type: 'normal',
  priority: 0,
  status: 'waiting',
  critical: false,
  wave: 1,
  depends: [],
  blockedBy: [],
  directDependents: 0,
  transitiveDependents: 0,
  sha: { lock: null, tip: null, merged: null },
  lease: null,
  attempts: 0,
  maxAttempts: 3,
  lastCommit: null,
  reservedBy: null,
  pr: null,
  allowedPaths: [],
  provides: [],
  inputs: [],
};

const node = layoutCells([cell], null).nodes[0]!;

/** render with nothing selected, then select the cell the way the search palette does */
function pick() {
  const { rerender } = render(<GraphView />);
  h.rf.setCenter.mockClear(); // the opening move is covered by opening.test.tsx
  h.panel.selection = ['A'];
  rerender(<GraphView />);
}

describe('center on selection', () => {
  beforeEach(() => {
    h.panel.state.cells = [cell];
    h.panel.selection = [];
    h.rf.setCenter.mockClear();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      toJSON: () => ({}),
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const offScreen = () => Object.assign(h.view, { x: -10000, y: -10000, zoom: 0.5 });
  const center = [node.x + NODE_W / 2, node.y + NODE_H / 2] as const;

  it('centers an off-screen cell at the current zoom', () => {
    offScreen();
    pick();
    expect(h.rf.setCenter).toHaveBeenCalledTimes(1);
    expect(h.rf.setCenter).toHaveBeenCalledWith(...center, { zoom: 0.5, duration: 200 });
  });

  it('does not animate under reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    offScreen();
    pick();
    expect(h.rf.setCenter).toHaveBeenCalledWith(...center, { zoom: 0.5, duration: 0 });
  });

  it('leaves the view alone for a visible cell', () => {
    Object.assign(h.view, { x: 100 - node.x, y: 100 - node.y, zoom: 1 });
    pick();
    expect(h.rf.setCenter).not.toHaveBeenCalled();
  });

  it('counts a partly visible cell as visible', () => {
    Object.assign(h.view, { x: -node.x - NODE_W / 2, y: -node.y - NODE_H / 2, zoom: 1 });
    pick();
    expect(h.rf.setCenter).not.toHaveBeenCalled();
  });
});
