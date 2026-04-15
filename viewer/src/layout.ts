// ============================================================================
// Smart manual layout — positions nodes based on call graph structure
// ============================================================================
// Strategy:
//   Row 0: Include node (centered)
//   Subsequent rows: BFS depth from entry point, with dead code at top
//   Within each row, nodes are sorted by their order field
//   Vertical spacing accounts for bodyLines count (expanded content size)
// ============================================================================

import type { ViewerGraph, ViewerNode } from './types';

const NODE_W = 280;   // estimated node width
const NODE_H = 160;   // estimated node height (header + pins)
const GAP_X = 60;     // horizontal gap between nodes
const GAP_Y = 80;     // vertical gap between rows
const START_X = 80;
const START_Y = 40;

interface LayoutResult {
  positions: Map<string, { x: number; y: number }>;
}

export function computeLayout(graph: ViewerGraph): LayoutResult {
  const positions = new Map<string, { x: number; y: number }>();

  // Build adjacency: who calls whom
  const callTargets = new Map<string, Set<string>>(); // nodeId -> set of called nodeIds
  const nodeByLabel = new Map<string, ViewerNode>();
  for (const n of graph.nodes) {
    if (n.label.trim()) nodeByLabel.set(n.label.trim(), n);
  }

  for (const n of graph.nodes) {
    const targets = new Set<string>();
    for (const c of (n.calls ?? [])) {
      const target = nodeByLabel.get(c);
      if (target && target.id !== n.id) targets.add(target.id);
    }
    callTargets.set(n.id, targets);
  }

  // BFS from entry nodes to compute depth (entry = deepest, callees = shallower)
  const entryNodes = graph.nodes.filter(n => n.isEntry);
  const depth = new Map<string, number>();
  const assigned = new Set<string>();

  // Start BFS from entry points (they get depth 0, things they call get depth -1, etc.)
  // We reverse it at the end: highest depth = bottom row
  const queue: { id: string; d: number }[] = [];
  for (const e of entryNodes) {
    queue.push({ id: e.id, d: 0 });
    depth.set(e.id, 0);
  }

  // Also add non-dead, non-entry nodes that aren't reached from entry as starting points
  const aliveNonEntry = graph.nodes.filter(n => !n.isEntry && !n.isDeadCode);
  for (const n of aliveNonEntry) {
    if (!depth.has(n.id)) {
      queue.push({ id: n.id, d: 0 });
      depth.set(n.id, 0);
    }
  }

  while (queue.length > 0) {
    const { id, d } = queue.shift()!;
    const targets = callTargets.get(id);
    if (!targets) continue;
    for (const tid of targets) {
      const existingDepth = depth.get(tid);
      const newDepth = d - 1;
      if (existingDepth == null || newDepth < existingDepth) {
        depth.set(tid, newDepth);
        queue.push({ id: tid, d: newDepth });
      }
    }
  }

  // Classify nodes into rows
  // Dead code nodes that weren't reached → separate top row
  const deadNodes: ViewerNode[] = [];
  const depthBuckets = new Map<number, ViewerNode[]>();

  for (const n of graph.nodes) {
    if (n.isDeadCode && !depth.has(n.id)) {
      deadNodes.push(n);
    } else {
      const d = depth.get(n.id) ?? 0;
      if (!depthBuckets.has(d)) depthBuckets.set(d, []);
      depthBuckets.get(d)!.push(n);
    }
  }

  // Sort depth keys (most negative = top, 0 = bottom for entry)
  const sortedDepths = [...depthBuckets.keys()].sort((a, b) => a - b);

  // Build rows: dead first, then by depth (callees above callers)
  const rows: ViewerNode[][] = [];
  if (deadNodes.length > 0) {
    deadNodes.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    rows.push(deadNodes);
  }
  for (const d of sortedDepths) {
    const row = depthBuckets.get(d)!;
    row.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    rows.push(row);
  }

  let y = START_Y;

  // Row 0: Include node (always at top)
  if (graph.combinedInclude) {
    const maxRowWidth = Math.max(
      ...rows.map(r => r.length * (NODE_W + GAP_X) - GAP_X),
      NODE_W
    );
    const cx = START_X + maxRowWidth / 2 - NODE_W / 2;
    positions.set(graph.combinedInclude.id, { x: Math.max(START_X, cx), y });
    y += 100 + GAP_Y;
  }

  // Layout each row
  const maxRowWidth = Math.max(
    ...rows.map(r => r.length * (NODE_W + GAP_X) - GAP_X),
    NODE_W
  );

  for (const row of rows) {
    if (row.length === 0) continue;

    const totalW = row.length * (NODE_W + GAP_X) - GAP_X;
    const offsetX = START_X + Math.max(0, (maxRowWidth - totalW) / 2);

    for (let i = 0; i < row.length; i++) {
      const x = offsetX + i * (NODE_W + GAP_X);
      positions.set(row[i].id, { x, y });
    }

    // Row height based on tallest node's body
    const maxBody = Math.max(0, ...row.map(n => (n.bodyLines?.length ?? 0)));
    const rowH = NODE_H + Math.min(maxBody * 13, 200);
    y += rowH + GAP_Y;
  }

  return { positions };
}
