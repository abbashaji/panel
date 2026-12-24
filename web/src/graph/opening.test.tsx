import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelCell } from '../core/types';
import GraphView from './index';
import { NODE_H, NODE_W, layoutCells } from './layout';

// jsdom lacks what React Flow measures with.
const observers: { el: Element; run: () => void }[] = [];
class RO {
  constructor(private cb: () => void) {}
  observe(el: Element) {
    observers.push({ el, run: this.cb });
  }
  unobserve() {}
  disconnect() {}
}
(globalThis as any).DOMMatrixReadOnly ??= class {
  m22 = 1;
  constructor(_t?: string) {}
};

const h = vi.hoisted(() => {
  const rf = { getViewport: () => ({ x: 0, y: 0, zoom: 1 }), getZoom: () => 1, setCenter: vi.fn(), fitView: vi.fn() };
  const panel = {
    state: null as null | { cells: unknown[]; bottleneck: null },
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
  return { panel, rf };
});

vi.mock('../core/store', async (orig) => {
  const real = await orig<typeof import('../core/store')>();
  return { ...real, usePanel: () => h.panel };
});

vi.mock('@xyflow/react', async (orig) => {
  const real = await orig<typeof import('@xyflow/react')>();
  return { ...real, useReactFlow: () => h.rf };
});

function cell(id: string, wave: number, status: PanelCell['status']): PanelCell {
  return {
    id,
    title: `Cell ${id}`,
    type: 'normal',
    priority: 0,
    status,
    critical: false,
    wave,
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
}

const load = (cells: PanelCell[]) => {
  h.panel.state = { cells, bottleneck: null };
};

function centerOf(cells: PanelCell[], id: string) {
  const n = layoutCells(cells, null).nodes.find((x) => x.id === id)!;
  return [n.x + NODE_W / 2, n.y + NODE_H / 2, { zoom: 1, duration: 0 }] as const;
}

let size = 600;

describe('opening view', () => {
  beforeEach(() => {
    size = 600;
    observers.length = 0;
    h.panel.state = null;
    h.panel.repo = 'demo/panel';
    h.rf.setCenter.mockClear();
    vi.stubGlobal('ResizeObserver', RO);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ x: 0, y: 0, top: 0, left: 0, right: size, bottom: size, width: size, height: size, toJSON: () => ({}) }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const mixed = [cell('A', 1, 'done'), cell('C', 3, 'waiting'), cell('B', 2, 'ready')];
  const finished = [cell('A', 1, 'done'), cell('B', 2, 'done'), cell('C', 3, 'done')];

  it('centers once on the first unfinished cell when the cells load', () => {
    const { rerender } = render(<GraphView />);
    expect(h.rf.setCenter).not.toHaveBeenCalled();
    load(mixed);
    rerender(<GraphView />);
    expect(h.rf.setCenter).toHaveBeenCalledTimes(1);
    expect(h.rf.setCenter).toHaveBeenCalledWith(...centerOf(mixed, 'B'));
    load([cell('A', 1, 'done'), cell('C', 3, 'ready'), cell('B', 2, 'done')]);
    rerender(<GraphView />);
    expect(h.rf.setCenter).toHaveBeenCalledTimes(1);
  });

  it('centers on the latest wave when all cells are done', () => {
    load(finished);
    render(<GraphView />);
    expect(h.rf.setCenter).toHaveBeenCalledTimes(1);
    expect(h.rf.setCenter).toHaveBeenCalledWith(...centerOf(finished, 'C'));
  });

  it('waits until the pane has a size', () => {
    size = 0;
    load(mixed);
    render(<GraphView />);
    expect(h.rf.setCenter).not.toHaveBeenCalled();
    size = 600;
    act(() => observers.filter((o) => o.el.classList.contains('flex-1')).forEach((o) => o.run()));
    expect(h.rf.setCenter).toHaveBeenCalledTimes(1);
  });

  it('centers again for another repository, not on the previous cells', () => {
    load(mixed);
    const { rerender } = render(<GraphView />);
    h.panel.repo = 'demo/other';
    rerender(<GraphView />);
    expect(h.rf.setCenter).toHaveBeenCalledTimes(1);
    load(finished);
    rerender(<GraphView />);
    expect(h.rf.setCenter).toHaveBeenCalledTimes(2);
    expect(h.rf.setCenter).toHaveBeenLastCalledWith(...centerOf(finished, 'C'));
  });
});
