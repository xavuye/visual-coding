// ============================================================================
// GRAPHVIZ EXPORT — render graph as DOT format for visual sanity check
// ============================================================================
// Usage: npx tsx src/graphviz-export.ts
// Then:  dot -Tpng output.dot -o output.png  (if Graphviz installed)
//   or:  paste the DOT output into https://dreampuf.github.io/GraphvizOnline/
// ============================================================================

import { writeFileSync } from "node:fs";
import {
  Graph,
  Node,
  NodeStatus,
  NodeCategory,
  EdgeKind,
  type Edge,
  type Pin,
  typeToString,
} from "./core/index.js";

// ── Export options ─────────────────────────────────────────────────────

export type OrderMode = "smart" | "original";

export interface ExportOptions {
  /**
   * "smart"    — includes go left, free functions go left, entry goes right.
   * "original" — preserve parse order (top of file = top of graph).
   */
  orderMode?: OrderMode;

  /**
   * When true, call sites embed the full callee node inline.
   * When false (default), only a dashed call-arrow is drawn.
   */
  expandInlineCallSites?: boolean;

  /** Wrap all nodes in a grey file-container subgraph */
  showFileContainer?: boolean;

  /** Show function body code in nodes (default: true). */
  expanded?: boolean;
}

// ── Colors ────────────────────────────────────────────────────────────

const COLOR = {
  normal:        "#4A90D9",  // blue
  normalFill:    "#EAF4FB",
  raw:           "#E67E22",  // orange
  rawFill:       "#FEF5EC",
  error:         "#C0392B",  // red
  errorFill:     "#FDEDEC",
  stub:          "#95A5A6",  // grey
  stubFill:      "#F2F3F4",
  dead:          "#FFFFFF",  // white = dead/unused code
  deadBorder:    "#BDC3C7",
  include:       "#9B59B6",  // light purple
  includeFill:   "#F5EEF8",
  fileContainer: "#E8E8E8",  // greyish file background
  edgeData:      "#555555",
  edgeExec:      "#2E86C1",
  edgeCall:      "#1A5276",
  edgeInclude:   "#7D3C98",
  comment:       "#7F8C8D",
};

// ── Node border/fill selector ─────────────────────────────────────────

function nodeColors(node: Node): { color: string; fill: string; extra: string } {
  if (node.isDeadCode) {
    return { color: COLOR.deadBorder, fill: COLOR.dead, extra: 'style="filled,dashed"' };
  }
  if (node.category === NodeCategory.Include) {
    return { color: COLOR.include, fill: COLOR.includeFill, extra: 'style="filled"' };
  }
  switch (node.status) {
    case NodeStatus.Error:
      return { color: COLOR.error,  fill: COLOR.errorFill, extra: 'style="filled,bold"' };
    case NodeStatus.Raw:
      return { color: COLOR.raw,    fill: COLOR.rawFill,   extra: 'style="filled"' };
    case NodeStatus.Stub:
      return { color: COLOR.stub,   fill: COLOR.stubFill,  extra: 'style="filled,dashed"' };
    default:
      return { color: COLOR.normal, fill: COLOR.normalFill, extra: 'style="filled"' };
  }
}

// ── Sanitize strings for DOT record labels ────────────────────────────

function san(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/"/g,  '\\"')
    .replace(/</g,  "\\<")
    .replace(/>/g,  "\\>")
    .replace(/\|/g, "\\|")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/\n/g, "\\n");
}

// ── HTML entity escaping for HTML-like labels ─────────────────────────

function htmlSan(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ── Extract return expression from function body ──────────────────────

function extractReturnExpr(node: Node): string | null {
  const body = node.metadata["body"] as string[] | undefined;
  if (!body) return null;
  for (const line of body) {
    const m = line.match(/^\s*return\s+(.+?)\s*;?\s*$/);
    if (m) return m[1];
  }
  return null;
}

// ── Single node → DOT statement (HTML table label) ────────────────────

function dotNode(node: Node, opts: ExportOptions): string {
  const { color, fill } = nodeColors(node);

  // Entry nodes display as FUNCTION (same visual treatment)
  const catLabel = node.category === NodeCategory.Entry
    ? "FUNCTION"
    : node.category.toUpperCase();

  // Include node: keep simple record label
  if (node.category === NodeCategory.Include) {
    const label = `INCLUDE\\n${san(node.includePath ?? node.name)}`;
    const tooltip = node.metadata["fromFunction"]
      ? ` tooltip="included inside: ${san(String(node.metadata["fromFunction"]))}"` : "";
    return `  n${node.id} [shape=record, style="filled", color="${color}", fillcolor="${fill}", label="${label}"${tooltip}];`;
  }

  // Separate pins by kind
  const inputExec = node.inputs.filter(p => p.pinType.kind === "exec");
  const inputData = node.inputs.filter(p => p.pinType.kind === "data");
  const outputExec = node.outputs.filter(p => p.pinType.kind === "exec");
  const outputData = node.outputs.filter(p => p.pinType.kind === "data");

  const hasInputs = inputExec.length > 0 || inputData.length > 0;
  const hasOutputs = outputExec.length > 0 || outputData.length > 0;
  const colCount = (hasInputs ? 1 : 0) + 1 + (hasOutputs ? 1 : 0);

  const tableRows: string[] = [];

  // Comment bar (orange) above the node content
  if (node.attachedComment) {
    tableRows.push(
      `<TR><TD COLSPAN="${colCount}" BGCOLOR="${COLOR.rawFill}" ALIGN="LEFT">` +
      `<FONT COLOR="${COLOR.raw}">// ${htmlSan(node.attachedComment)}</FONT></TD></TR>`
    );
  }

  // Main content row: [inputs] | center | [outputs]
  const mainCells: string[] = [];

  // Input column: ARGUMENTS header + parameter pins (vertical stack)
  if (hasInputs) {
    const pinCells: string[] = [];
    if (inputExec.length > 0) {
      pinCells.push(`<TR><TD PORT="${inputExec[0].id}"><B>ARGUMENTS</B></TD></TR>`);
    }
    for (const p of inputData) {
      const typeStr = p.pinType.kind === "data" ? typeToString(p.pinType.dataType) : "";
      pinCells.push(`<TR><TD PORT="${p.id}">${htmlSan(p.name)}: ${htmlSan(typeStr)}</TD></TR>`);
    }
    mainCells.push(
      `<TD VALIGN="TOP"><TABLE BORDER="0" CELLBORDER="1" CELLSPACING="4">` +
      pinCells.join("") + `</TABLE></TD>`
    );
  }

  // Center: category + name + annotations
  let center = `<B>${htmlSan(catLabel)}</B><BR/>${htmlSan(node.name)}`;
  if (node.category === NodeCategory.Entry) center += `<BR/><I>[entry point]</I>`;
  if (node.isDeadCode) center += `<BR/><I>[DEAD CODE - never called]</I>`;
  mainCells.push(`<TD VALIGN="MIDDLE">${center}</TD>`);

  // Output column: RETURN header + expression: type pins (vertical stack)
  if (hasOutputs) {
    const pinCells: string[] = [];
    if (outputExec.length > 0) {
      pinCells.push(`<TR><TD PORT="${outputExec[0].id}"><B>RETURN</B></TD></TR>`);
    }
    // Extract return expression from body for detailed display
    const returnExpr = extractReturnExpr(node);
    for (const p of outputData) {
      const typeStr = p.pinType.kind === "data" ? typeToString(p.pinType.dataType) : "";
      const label = returnExpr
        ? `${htmlSan(returnExpr)}: ${htmlSan(typeStr)}`
        : htmlSan(typeStr);
      pinCells.push(`<TR><TD PORT="${p.id}">${label}</TD></TR>`);
    }
    mainCells.push(
      `<TD VALIGN="TOP"><TABLE BORDER="0" CELLBORDER="1" CELLSPACING="4">` +
      pinCells.join("") + `</TABLE></TD>`
    );
  }

  tableRows.push(`<TR>${mainCells.join("")}</TR>`);

  // EXPAND section: show function body in a bordered container, or "[EXPAND]" placeholder
  const bodyLines = node.metadata["body"] as string[] | undefined;
  const expandableLines = bodyLines?.filter(l => !/^\s*return\b/.test(l)) ?? [];
  if (expandableLines.length > 0) {
    if (opts.expanded !== false) {
      // Expanded: show body code, highlight error lines in red if applicable
      const errorStart = node.errorLines?.start;
      const errorEnd = node.errorLines?.end;
      const bodyHtml = expandableLines
        .map((l, _i) => {
          const escaped = htmlSan(l);
          // If this node has error lines, mark matching lines red
          if (node.status === NodeStatus.Error && errorStart != null && errorEnd != null) {
            return `<FONT COLOR="${COLOR.error}"><U>${escaped}</U></FONT>`;
          }
          return escaped;
        })
        .join(`<BR ALIGN="LEFT"/>`);
      tableRows.push(
        `<TR><TD COLSPAN="${colCount}"><TABLE BORDER="0" CELLBORDER="1" CELLSPACING="4">` +
        `<TR><TD BGCOLOR="#F8F8F8" ALIGN="LEFT"><FONT POINT-SIZE="8" FACE="Consolas">${bodyHtml}<BR ALIGN="LEFT"/></FONT></TD></TR>` +
        `</TABLE></TD></TR>`
      );
      // COLLAPSE label below expanded code
      tableRows.push(
        `<TR><TD COLSPAN="${colCount}"><U><FONT POINT-SIZE="8" COLOR="#555555">[COLLAPSE]</FONT></U></TD></TR>`
      );
    } else {
      // Collapsed: show underlined EXPAND placeholder
      tableRows.push(
        `<TR><TD COLSPAN="${colCount}"><U><FONT POINT-SIZE="8" COLOR="#555555">[EXPAND]</FONT></U></TD></TR>`
      );
    }
  }

  // Error bar (red) at bottom — similar to comment bar at top
  if (node.status === NodeStatus.Error) {
    const errMsg = htmlSan(node.errorMessage ?? "parse error");
    const alreadyHasLines = node.errorMessage?.includes("lines");
    const lineRef = (!alreadyHasLines && node.errorLines)
      ? ` (lines ${node.errorLines.start}-${node.errorLines.end})`
      : "";
    tableRows.push(
      `<TR><TD COLSPAN="${colCount}" BGCOLOR="${COLOR.errorFill}" ALIGN="LEFT">` +
      `<FONT COLOR="${COLOR.error}">${errMsg}${lineRef}</FONT></TD></TR>`
    );
  }

  // Build final HTML label
  const borderWidth = node.status === NodeStatus.Error ? 3 : 2;
  const tooltip = node.attachedComment
    ? ` tooltip="${san(node.attachedComment)}"` : "";

  const label = `<<TABLE BORDER="${borderWidth}" CELLBORDER="0" CELLSPACING="0" COLOR="${color}" BGCOLOR="${fill}">${tableRows.join("")}</TABLE>>`;

  return `  n${node.id} [shape=none, label=${label}${tooltip}];`;
}

// ── Comment node as a floating note-box ───────────────────────────────

function dotCommentBox(node: Node, targetId: number | null): string[] {
  const text = san(node.metadata["text"] as string ?? node.name);
  const out: string[] = [];
  out.push(
    `  n${node.id} [shape=note, style="filled", fillcolor="#FDFEFE", color="${COLOR.comment}", ` +
    `fontcolor="${COLOR.comment}", fontsize=9, label="${text}"];`
  );
  if (targetId !== null) {
    out.push(
      `  n${node.id} -> n${targetId} [style=dashed, color="${COLOR.comment}", arrowhead=none, label="describes"];`
    );
  }
  return out;
}

// ── Smart ordering ────────────────────────────────────────────────────

function smartOrder(graph: Graph): number[] {
  const all = [...graph.nodes.values()];

  // Build the set of node IDs that are called by at least one other node
  const calledIds = new Set<number>();
  for (const edge of graph.edges.values()) {
    if (edge.kind === EdgeKind.Call) calledIds.add(edge.targetNodeId);
  }
  for (const n of all) {
    if (n.calls) {
      for (const name of n.calls) {
        const callee = all.find(x => x.name === name);
        if (callee) calledIds.add(callee.id);
      }
    }
  }

  // Rank:
  //   0 — include nodes
  //   1 — comment nodes (sorted alongside their targets)
  //   2 — free / uncalled functions (left column)
  //   3 — called functions
  //   4 — dead code (right fringe)
  //   5 — entry node (far right)
  const rank = (n: Node): number => {
    if (n.category === NodeCategory.Include) return 0;
    if (n.category === NodeCategory.Comment) return 1;
    if (n.category === NodeCategory.Entry) return 5;
    if (n.isDeadCode) return 4;
    if (
      (n.category === NodeCategory.Function || n.category === NodeCategory.Container)
      && !calledIds.has(n.id)
    ) return 2;
    return 3;
  };

  return all
    .slice()
    .sort((a, b) => rank(a) - rank(b) || a.id - b.id)
    .map(n => n.id);
}

// ── Map comment nodes to the node they precede ────────────────────────

function commentTargetMap(orderedIds: number[], graph: Graph): Map<number, number | null> {
  const result = new Map<number, number | null>();
  for (let i = 0; i < orderedIds.length; i++) {
    const n = graph.nodes.get(orderedIds[i]);
    if (!n || n.category !== NodeCategory.Comment) continue;
    let target: number | null = null;
    for (let j = i + 1; j < orderedIds.length; j++) {
      const next = graph.nodes.get(orderedIds[j]);
      if (next && next.category !== NodeCategory.Comment) {
        target = next.id;
        break;
      }
    }
    result.set(n.id, target);
  }
  return result;
}

// ── Single edge → DOT statement ───────────────────────────────────────

function dotEdge(edge: Edge, graph: Graph): string | null {
  const src = graph.nodes.get(edge.sourceNodeId);
  const tgt = graph.nodes.get(edge.targetNodeId);
  if (!src || !tgt) return null;

  // Pin-based (data / exec)
  if (edge.sourcePinId !== -1 && edge.targetPinId !== -1) {
    const srcPin = src.outputs.find(p => p.id === edge.sourcePinId);
    if (srcPin?.pinType.kind === "exec") {
      return `  n${edge.sourceNodeId}:${edge.sourcePinId} -> n${edge.targetNodeId}:${edge.targetPinId}` +
        ` [color="${COLOR.edgeExec}", penwidth=2, style=bold, label="exec"];`;
    }
    const typeLabel = srcPin?.pinType.kind === "data"
      ? san(typeToString(srcPin.pinType.dataType)) : "";
    return `  n${edge.sourceNodeId}:${edge.sourcePinId} -> n${edge.targetNodeId}:${edge.targetPinId}` +
      ` [color="${COLOR.edgeData}", label="${typeLabel}"];`;
  }

  // Call arrow
  if (edge.kind === EdgeKind.Call) {
    const lbl = edge.label ? san(edge.label) : "calls";
    return `  n${edge.sourceNodeId} -> n${edge.targetNodeId}` +
      ` [color="${COLOR.edgeCall}", style=dashed, penwidth=1.5, label="${lbl}", arrowhead=open, headclip=true, tailclip=true];`;
  }

  // Include dependency
  if (edge.kind === EdgeKind.Include) {
    return `  n${edge.sourceNodeId} -> n${edge.targetNodeId}` +
      ` [color="${COLOR.edgeInclude}", style=dotted, arrowhead=open, label="uses"];`;
  }

  return null;
}

// ── Whether a node is ever targeted by a call edge ────────────────────

function isCalled(nodeId: number, graph: Graph): boolean {
  for (const edge of graph.edges.values()) {
    if (edge.kind === EdgeKind.Call && edge.targetNodeId === nodeId) return true;
  }
  const target = graph.nodes.get(nodeId);
  if (!target) return false;
  for (const n of graph.nodes.values()) {
    if (n.id !== nodeId && n.calls?.includes(target.name)) return true;
  }
  return false;
}

// ── Main export ───────────────────────────────────────────────────────

export function graphToDot(graph: Graph, opts: ExportOptions = {}): string {
  const {
    orderMode = "smart",
    expandInlineCallSites = false,
    showFileContainer = true,
  } = opts;

  const orderedIds = orderMode === "smart"
    ? smartOrder(graph)
    : [...graph.nodes.keys()];

  const commentTargets = commentTargetMap(orderedIds, graph);

  const emitNode = (id: number, indent: string): string[] => {
    const node = graph.nodes.get(id);
    if (!node) return [];
    if (node.category === NodeCategory.Comment) {
      return dotCommentBox(node, commentTargets.get(id) ?? null)
        .map(l => indent + l.trimStart());
    }
    return [indent + dotNode(node, opts).trimStart()];
  };

  const lines: string[] = [];
  lines.push(`digraph "${san(graph.metadata.name)}" {`);
  lines.push(`  rankdir=TB;`);
  lines.push(`  graph [fontname="Consolas", fontsize=11, splines=curved];`);
  lines.push(`  node  [fontname="Consolas", fontsize=10, margin="0.2,0.1"];`);
  lines.push(`  edge  [fontname="Consolas", fontsize=8];`);
  lines.push("");

  if (showFileContainer) {
    lines.push(`  subgraph cluster_file {`);
    lines.push(`    label="${san(graph.metadata.name)} [${san(graph.metadata.language)}]";`);
    lines.push(`    style="filled";`);
    lines.push(`    fillcolor="${COLOR.fileContainer}";`);
    lines.push(`    color="#AAAAAA";`);
    lines.push(`    fontname="Consolas Bold";`);
    lines.push(`    fontsize=12;`);
    lines.push(`    labeljust=l;`);
    lines.push("");

    // Separate node IDs by role
    const includeIds = orderedIds.filter(id =>
      graph.nodes.get(id)?.category === NodeCategory.Include
    );
    const deadFreeIds = orderedIds.filter(id => {
      const n = graph.nodes.get(id);
      if (!n) return false;
      if (n.category === NodeCategory.Include) return false;
      return n.isDeadCode
        || (
          (n.category === NodeCategory.Function || n.category === NodeCategory.Container)
          && !isCalled(id, graph)
        );
    });
    const sideIds = new Set([...includeIds, ...deadFreeIds]);
    const restIds = orderedIds.filter(id => !sideIds.has(id));

    // Emit a SINGLE combined include node with structured layout
    if (includeIds.length > 0) {
      const includeNames = includeIds
        .map(id => graph.nodes.get(id))
        .filter(Boolean)
        .map(n => san(n!.includePath ?? n!.name));
      // Build rows of up to 3 libraries each
      const rows: string[] = [];
      for (let r = 0; r < includeNames.length; r += 3) {
        const chunk = includeNames.slice(r, r + 3);
        rows.push("{" + chunk.join(" | ") + "}");
      }
      const includeLabel = "INCLUDE|" + rows.join("|");
      lines.push(`    n_includes [shape=record, style="filled", color="${COLOR.include}", fillcolor="${COLOR.includeFill}", label="${includeLabel}"];`);
    }
    // Emit dead/free nodes, then rest
    for (const id of deadFreeIds) {
      for (const l of emitNode(id, "    ")) lines.push(l);
    }
    for (const id of restIds) {
      for (const l of emitNode(id, "    ")) lines.push(l);
    }
    lines.push("");

    // Force vertical ordering: combined include node above everything else
    const allNonInclude = [...deadFreeIds, ...restIds];
    if (includeIds.length > 0 && allNonInclude.length > 0) {
      lines.push(`    n_includes -> n${allNonInclude[0]} [style=invis, weight=100];`);
    }
    lines.push("");

    // Emit ALL edges INSIDE the cluster (so nodes aren't pulled outside)
    for (const edge of graph.edges.values()) {
      const dot = dotEdge(edge, graph);
      if (dot) lines.push("  " + dot.trimStart());
    }

    // Auto call arrows from node.calls metadata
    const explicitCallPairs = new Set<string>();
    for (const edge of graph.edges.values()) {
      if (edge.kind === EdgeKind.Call) {
        explicitCallPairs.add(`${edge.sourceNodeId}->${edge.targetNodeId}`);
      }
    }
    for (const node of graph.nodes.values()) {
      if (!node.calls) continue;
      for (const calledName of node.calls) {
        const callee = [...graph.nodes.values()].find(n => n.name === calledName);
        if (!callee) continue;
        const key = `${node.id}->${callee.id}`;
        if (explicitCallPairs.has(key)) continue;
        lines.push(
          `    n${node.id} -> n${callee.id}` +
          ` [color="${COLOR.edgeCall}", style=dashed, penwidth=1.5, label="calls", arrowhead=open, headclip=true, tailclip=true];`
        );
      }
    }

    lines.push(`  }`);
  } else {
    for (const id of orderedIds) {
      for (const l of emitNode(id, "  ")) lines.push(l);
    }

    lines.push("");

    // Edges outside cluster when no file container
    for (const edge of graph.edges.values()) {
      const dot = dotEdge(edge, graph);
      if (dot) lines.push(dot);
    }

    const explicitCallPairs = new Set<string>();
    for (const edge of graph.edges.values()) {
      if (edge.kind === EdgeKind.Call) {
        explicitCallPairs.add(`${edge.sourceNodeId}->${edge.targetNodeId}`);
      }
    }
    for (const node of graph.nodes.values()) {
      if (!node.calls) continue;
      for (const calledName of node.calls) {
        const callee = [...graph.nodes.values()].find(n => n.name === calledName);
        if (!callee) continue;
        const key = `${node.id}->${callee.id}`;
        if (explicitCallPairs.has(key)) continue;
        lines.push(
          `  n${node.id} -> n${callee.id}` +
          ` [color="${COLOR.edgeCall}", style=dashed, penwidth=1.5, label="calls", arrowhead=open, headclip=true, tailclip=true];`
        );
      }
    }
  }

  lines.push("}");
  return lines.join("\n");
}

/** Export graph to a .dot file */
export function exportToDotFile(
  graph: Graph,
  filePath: string,
  opts: ExportOptions = {}
): void {
  const dot = graphToDot(graph, opts);
  writeFileSync(filePath, dot, "utf-8");
  console.log(`Exported graph to: ${filePath}`);
  console.log(`  Nodes: ${graph.nodes.size}, Edges: ${graph.edges.size}`);
  console.log(`  Errors: ${graph.getErrorNodes().length}`);
  const deadCount = [...graph.nodes.values()].filter(n => n.isDeadCode).length;
  if (deadCount > 0) {
    console.log(`  Dead code nodes: ${deadCount}`);
  }
  console.log(`\nTo visualize:`);
  console.log(`  Install Graphviz: dot -Tpng ${filePath} -o output.png`);
  console.log(`  Or paste into:    https://dreampuf.github.io/GraphvizOnline/`);
}
