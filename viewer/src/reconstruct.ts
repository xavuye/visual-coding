// ============================================================================
// reconstructSource — regenerate C++ source code from ViewerGraph data
// ============================================================================

import type { ViewerGraph, ViewerNode, ViewerEdge } from './types';

// ── Color tables by category (alive vs dead) ──────────────────────────

const ALIVE_COLORS: Record<string, { color: string; fill: string }> = {
  FUNCTION: { color: '#4A90D9', fill: '#EAF4FB' },
  ENTRY:    { color: '#4A90D9', fill: '#EAF4FB' },
  CLASS:    { color: '#7F8C8D', fill: '#F0F0F0' },
  STRUCT:   { color: '#7F8C8D', fill: '#F0F0F0' },
  UNION:    { color: '#7F8C8D', fill: '#F0F0F0' },
  ENUM:     { color: '#7F8C8D', fill: '#F0F0F0' },
  CONTAINER:{ color: '#7F8C8D', fill: '#F0F0F0' },
  NAMESPACE:{ color: '#27AE60', fill: '#EAFAF1' },
  CONTROL:  { color: '#F39C12', fill: '#FEF5E7' },
  FILE_HEADER: { color: '#E67E22', fill: '#FDF2E9' },
};
const DEAD_COLOR = { color: '#95A5A6', fill: '#F2F3F4' };

function getCategoryKey(n: ViewerNode): string {
  const cat = n.category.toUpperCase();
  if (cat === 'CONTAINER') {
    const ct = ((n.metadata?.containerType as string) || 'class').toUpperCase();
    if (['CLASS', 'STRUCT', 'UNION', 'ENUM'].includes(ct)) return ct;
    if (ct === 'NAMESPACE') return 'NAMESPACE';
    return 'CONTAINER';
  }
  if (cat === 'CONTROL' || ['IF', 'ELSE', 'FOR', 'WHILE', 'SWITCH', 'TRY/CATCH'].includes(cat)) return 'CONTROL';
  return cat;
}

/** Recompute calls, dead code status, colors, and call edges */
export function recomputeGraph(graph: ViewerGraph): ViewerGraph {
  const nodeLabels = new Set(graph.nodes.map(n => n.label.trim()).filter(l => l.length > 0));

  // 1. Scan bodyLines for function calls → rebuild calls[]
  const updatedNodes = graph.nodes.map(n => {
    const calls: string[] = [];
    const ownLabel = n.label.trim();
    if (n.bodyLines) {
      for (const line of n.bodyLines) {
        for (const label of nodeLabels) {
          if (label !== ownLabel && (line.includes(label + '(') || line.includes(label + ' ('))) {
            if (!calls.includes(label)) calls.push(label);
          }
        }
      }
    }
    return { ...n, calls };
  });

  // 2. Build set of called labels
  const calledLabels = new Set<string>();
  for (const n of updatedNodes) {
    for (const c of n.calls) calledLabels.add(c);
  }

  // 3. Determine dead code via transitive reachability from entry points
  //    A node is alive if it's an entry point OR called (directly/indirectly) by an alive node
  const aliveLabels = new Set<string>();

  // Use nodes as-is — entry points are managed explicitly by the user
  // (main is auto-set on initial parse, not on every recompute)
  const effectiveNodes = updatedNodes;

  // Check if any node is an entry point; if none, treat ALL named nodes as alive
  const hasAnyEntry = effectiveNodes.some(n => n.isEntry && n.label.trim());
  if (!hasAnyEntry) {
    // No entry points → don't mark anything as dead (all named nodes alive)
    for (const n of effectiveNodes) {
      if (n.label.trim()) aliveLabels.add(n.label.trim());
    }
  } else {
    // BFS forward: start from entry points, follow their calls transitively
    const queue: string[] = [];
    for (const n of effectiveNodes) {
      if (n.isEntry && n.label.trim()) {
        aliveLabels.add(n.label.trim());
        queue.push(n.label.trim());
      }
    }
    while (queue.length > 0) {
      const current = queue.shift()!;
      const node = effectiveNodes.find(n => n.label.trim() === current);
      if (!node) continue;
      for (const called of node.calls) {
        if (!aliveLabels.has(called)) {
          aliveLabels.add(called);
          queue.push(called);
        }
      }
    }
  }

  // Detect file header comment: nameless node at lowest order whose bodyLines are all comments or empty
  const minOrder = effectiveNodes.length > 0 ? Math.min(...effectiveNodes.map(n => n.order ?? Infinity)) : Infinity;
  const incOrder = graph.combinedInclude?.order ?? Infinity;

  const isFileHeaderComment = (n: ViewerNode): boolean => {
    if (n.label.trim()) return false;
    const order = n.order ?? Infinity;
    if (order > minOrder) return false;
    if (order > incOrder) return false; // must be above the include block
    const lines = n.bodyLines ?? [];
    if (lines.length === 0) return false;
    return lines.every(l => l.trim() === '' || l.trim().startsWith('//'));
  };

  const finalNodes = effectiveNodes.map(n => {
    const trimLabel = n.label.trim();
    if (isFileHeaderComment(n)) {
      const colors = ALIVE_COLORS.FILE_HEADER;
      return { ...n, isDeadCode: false, color: colors.color, fill: colors.fill, metadata: { ...n.metadata, _fileHeader: true } };
    }
    const isDead = !trimLabel || !aliveLabels.has(trimLabel);
    const catKey = getCategoryKey(n);
    const colors = isDead ? DEAD_COLOR : (ALIVE_COLORS[catKey] || ALIVE_COLORS.FUNCTION);
    return { ...n, isDeadCode: isDead, color: colors.color, fill: colors.fill };
  });

  // 4. Rebuild call edges
  const nonCallEdges = graph.edges.filter(e => e.kind !== 'call');
  const callEdges: ViewerEdge[] = [];
  const nodeById = new Map(finalNodes.map(n => [n.label, n.id]));
  let edgeIdx = 0;
  for (const n of finalNodes) {
    for (const calledLabel of n.calls) {
      const targetId = nodeById.get(calledLabel);
      if (targetId && targetId !== n.id) {
        callEdges.push({
          id: `call_${n.id}_${targetId}_${edgeIdx++}`,
          from: n.id,
          to: targetId,
          kind: 'call',
          label: '',
          color: '#1A5276',
          style: 'dashed',
          width: 1.5,
        });
      }
    }
  }

  return { ...graph, nodes: finalNodes, edges: [...nonCallEdges, ...callEdges] };
}

/** Display-friendly category string */
export function displayCategory(node: ViewerNode): string {
  // File header comment node
  if (node.metadata?._fileHeader) return 'FILE HEADER';

  // Empty/nameless nodes show as CUSTOM
  if (!node.label.trim()) return 'CUSTOM';

  const cat = node.category.toUpperCase();
  if (cat === 'FUNCTION' || cat === 'ENTRY') {
    const od = node.outputs.find(p => p.kind === 'data');
    const rt = od?.typeLabel || 'void';
    return `FUNCTION (${rt})`;
  }
  if (cat === 'CONTAINER') {
    return ((node.metadata?.containerType as string) || 'class').toUpperCase();
  }
  if (cat === 'CONTROL') {
    return ((node.metadata?.controlType as string) || 'control').toUpperCase();
  }
  return cat;
}

/** Get return type from output data pins */
function getReturnType(n: ViewerNode): string {
  const od = n.outputs.filter(p => p.kind === 'data');
  if (od.length > 0) return od[0].typeLabel;
  return 'void';
}

/** Order nodes by their order field, falling back to dead/free → called → entry */
function orderNodes(graph: ViewerGraph): ViewerNode[] {
  const hasOrders = graph.nodes.every(n => n.order != null);
  if (hasOrders) {
    return [...graph.nodes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }
  const dead: ViewerNode[] = [];
  const regular: ViewerNode[] = [];
  const entry: ViewerNode[] = [];
  for (const n of graph.nodes) {
    if (n.isEntry) entry.push(n);
    else if (n.isDeadCode) dead.push(n);
    else regular.push(n);
  }
  return [...dead, ...regular, ...entry];
}

/** Reconstruct C++ source code from the current graph state */
export function reconstructSource(graph: ViewerGraph): string {
  const lines: string[] = [];

  // Build unified ordered list of chunks: include + nodes
  type Chunk = { order: number; kind: 'include' } | { order: number; kind: 'node'; node: ViewerNode };
  const chunks: Chunk[] = [];

  if (graph.combinedInclude) {
    chunks.push({ order: graph.combinedInclude.order ?? -1, kind: 'include' });
  }

  const orderedNodes = orderNodes(graph);
  for (const n of orderedNodes) {
    chunks.push({ order: n.order ?? 0, kind: 'node', node: n });
  }

  chunks.sort((a, b) => a.order - b.order);

  for (const chunk of chunks) {
    if (chunk.kind === 'include') {
      if (graph.combinedInclude) {
        for (let li = 0; li < graph.combinedInclude.libraries.length; li++) {
          const lib = graph.combinedInclude.libraries[li];
          const cleaned = lib.trim().replace(/^<|>$/g, '');
          if (!cleaned) continue;
          const cmt = graph.combinedInclude.comments?.[li];
          lines.push(cmt ? `#include <${cleaned}> // ${cmt}` : `#include <${cleaned}>`);
        }
        if (graph.combinedInclude.libraries.some(l => l.trim())) lines.push('');
      }
      continue;
    }

    const n = chunk.node;
    if (n.comment) lines.push(`// ${n.comment}`);

    // Empty/nameless nodes: output raw bodyLines only (no function wrapper)
    if (!n.label.trim()) {
      if (n.bodyLines && n.bodyLines.length > 0) {
        for (const bl of n.bodyLines) lines.push(bl);
      }
      lines.push('');
      continue;
    }

    const cat = displayCategory(n);

    if (['CLASS', 'STRUCT', 'UNION', 'ENUM'].includes(cat)) {
      const keyword = cat.toLowerCase();
      lines.push(`${keyword} ${n.label} {`);
      if (n.bodyLines) {
        for (const bl of n.bodyLines) lines.push(`    ${bl}`);
      }
      lines.push('};');
    } else if (cat === 'NAMESPACE') {
      lines.push(`namespace ${n.label} {`);
      if (n.bodyLines) {
        for (const bl of n.bodyLines) lines.push(`    ${bl}`);
      }
      lines.push('}');
    } else if (['IF', 'ELSE', 'FOR', 'WHILE', 'SWITCH', 'TRY/CATCH'].includes(cat)) {
      const condition = (n.metadata?.condition as string) || '...';
      if (cat === 'IF') lines.push(`if (${condition}) {`);
      else if (cat === 'ELSE') lines.push(`else {`);
      else if (cat === 'FOR') lines.push(`for (${condition}) {`);
      else if (cat === 'WHILE') lines.push(`while (${condition}) {`);
      else if (cat === 'SWITCH') lines.push(`switch (${condition}) {`);
      else if (cat === 'TRY/CATCH') lines.push(`try {`);
      if (n.bodyLines) {
        for (const bl of n.bodyLines) lines.push(`    ${bl}`);
      }
      lines.push('}');
    } else {
      // FUNCTION (default)
      const returnType = getReturnType(n);
      const params = n.inputs
        .filter(p => p.kind === 'data')
        .map(p => `${p.typeLabel} ${p.name}`)
        .join(', ');
      lines.push(`${returnType} ${n.label}(${params}) {`);
      if (n.bodyLines) {
        for (const bl of n.bodyLines) lines.push(`    ${bl}`);
      }
      if (n.returnComment) {
        lines.push(`    // ${n.returnComment}`);
      }
      if (n.returnExpr != null && n.returnExpr !== '' && returnType !== 'void') {
        lines.push(`    return ${n.returnExpr};`);
      }
      lines.push('}');
    }
    lines.push('');
  }

  return lines.join('\n');
}
