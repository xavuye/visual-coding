// ============================================================================
// VIEWER EXPORT — serialize graph to JSON consumed by the interactive viewer
// ============================================================================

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
import { writeFileSync } from "node:fs";

// ── Viewer node shape ─────────────────────────────────────────────────

export interface ViewerPin {
  id: number;
  name: string;
  direction: "input" | "output";
  kind: "exec" | "data";
  typeLabel: string;
}

export interface ViewerNode {
  id: string;
  label: string;
  category: string;
  status: string;
  color: string;
  fill: string;
  borderStyle: "solid" | "dashed" | "bold";
  inputs: ViewerPin[];
  outputs: ViewerPin[];
  comment?: string;
  isDeadCode: boolean;
  isEntry: boolean;
  errorMessage?: string;
  errorLines?: { start: number; end: number };
  bodyLines?: string[];
  returnExpr?: string;
  calls?: string[];
  includePath?: string;
  position: { x: number; y: number };
  metadata: Record<string, unknown>;
}

export interface ViewerEdge {
  id: string;
  from: string;
  to: string;
  fromPin?: number;
  toPin?: number;
  kind: string;
  label: string;
  color: string;
  style: "solid" | "dashed" | "dotted";
  width: number;
}

export interface ViewerCombinedInclude {
  id: string;
  libraries: string[];
  comments?: (string | null)[];
}

export interface ViewerGraph {
  name: string;
  language: string;
  sourceCode?: string;
  nodes: ViewerNode[];
  edges: ViewerEdge[];
  combinedInclude?: ViewerCombinedInclude;
}

// ── Colors (same as graphviz-export) ──────────────────────────────────

const COLORS: Record<string, { color: string; fill: string }> = {
  normal:  { color: "#4A90D9", fill: "#EAF4FB" },
  raw:     { color: "#E67E22", fill: "#FEF5EC" },
  error:   { color: "#C0392B", fill: "#FDEDEC" },
  stub:    { color: "#95A5A6", fill: "#F2F3F4" },
  dead:    { color: "#BDC3C7", fill: "#FFFFFF" },
  include: { color: "#9B59B6", fill: "#F5EEF8" },
};

const EDGE_COLORS: Record<string, string> = {
  data:    "#555555",
  exec:    "#2E86C1",
  call:    "#1A5276",
  include: "#7D3C98",
};

// ── Helpers ───────────────────────────────────────────────────────────

function nodeColorKey(node: Node): string {
  if (node.isDeadCode) return "dead";
  if (node.category === NodeCategory.Include) return "include";
  switch (node.status) {
    case NodeStatus.Error: return "error";
    case NodeStatus.Raw:   return "raw";
    case NodeStatus.Stub:  return "stub";
    default:               return "normal";
  }
}

function extractReturnExpr(node: Node): string | null {
  const body = node.metadata["body"] as string[] | undefined;
  if (!body) return null;
  for (const line of body) {
    const m = line.match(/^\s*return\s+(.+?)\s*;?\s*$/);
    if (m) return m[1];
  }
  return null;
}

function pinToViewer(p: Pin): ViewerPin {
  return {
    id: p.id,
    name: p.name,
    direction: p.direction,
    kind: p.pinType.kind,
    typeLabel: p.pinType.kind === "data" ? typeToString(p.pinType.dataType) : "exec",
  };
}

// ── Main export ───────────────────────────────────────────────────────

export function graphToViewerJson(
  graph: Graph,
  sourceCode?: string
): ViewerGraph {
  const nodes: ViewerNode[] = [];
  const edges: ViewerEdge[] = [];
  const includeNodes: Node[] = [];

  for (const node of graph.nodes.values()) {
    if (node.category === NodeCategory.Include) {
      includeNodes.push(node);
      continue;
    }

    const ck = nodeColorKey(node);
    const { color, fill } = COLORS[ck];
    const catLabel = node.category === NodeCategory.Entry
      ? "FUNCTION" : node.category.toUpperCase();

    let borderStyle: "solid" | "dashed" | "bold" = "solid";
    if (node.isDeadCode || node.status === NodeStatus.Stub) borderStyle = "dashed";
    if (node.status === NodeStatus.Error) borderStyle = "bold";

    const body = node.metadata["body"] as string[] | undefined;
    const expandableBody = body?.filter(l => !/^\s*return\b/.test(l));

    nodes.push({
      id: `n${node.id}`,
      label: node.name,
      category: catLabel,
      status: node.status,
      color,
      fill,
      borderStyle,
      inputs: node.inputs.map(pinToViewer),
      outputs: node.outputs.map(pinToViewer),
      comment: node.attachedComment,
      isDeadCode: !!node.isDeadCode,
      isEntry: node.category === NodeCategory.Entry,
      errorMessage: node.errorMessage,
      errorLines: node.errorLines,
      bodyLines: expandableBody && expandableBody.length > 0 ? expandableBody : undefined,
      returnExpr: extractReturnExpr(node) ?? undefined,
      calls: node.calls,
      position: node.position,
      metadata: node.metadata,
    });
  }

  // Explicit graph edges
  for (const edge of graph.edges.values()) {
    const src = graph.nodes.get(edge.sourceNodeId);
    const tgt = graph.nodes.get(edge.targetNodeId);
    if (!src || !tgt) continue;

    let kind = edge.kind ?? EdgeKind.Data;
    let edgeColor = EDGE_COLORS[kind] ?? EDGE_COLORS.data;
    let style: "solid" | "dashed" | "dotted" = "solid";
    let width = 1;
    let label = "";

    if (edge.sourcePinId !== -1 && edge.targetPinId !== -1) {
      const srcPin = src.outputs.find(p => p.id === edge.sourcePinId);
      if (srcPin?.pinType.kind === "exec") {
        edgeColor = EDGE_COLORS.exec;
        style = "solid";
        width = 2;
        label = "exec";
      } else if (srcPin?.pinType.kind === "data") {
        label = typeToString(srcPin.pinType.dataType);
      }
    }

    if (kind === EdgeKind.Call) {
      edgeColor = EDGE_COLORS.call;
      style = "dashed";
      width = 1.5;
      label = edge.label ?? "calls";
    }
    if (kind === EdgeKind.Include) {
      edgeColor = EDGE_COLORS.include;
      style = "dotted";
      label = "uses";
    }

    edges.push({
      id: `e${edge.id}`,
      from: `n${edge.sourceNodeId}`,
      to: `n${edge.targetNodeId}`,
      fromPin: edge.sourcePinId !== -1 ? edge.sourcePinId : undefined,
      toPin: edge.targetPinId !== -1 ? edge.targetPinId : undefined,
      kind,
      label,
      color: edgeColor,
      style,
      width,
    });
  }

  // Auto call edges from node.calls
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
      edges.push({
        id: `call_${node.id}_${callee.id}`,
        from: `n${node.id}`,
        to: `n${callee.id}`,
        kind: EdgeKind.Call,
        label: "calls",
        color: EDGE_COLORS.call,
        style: "dashed",
        width: 1.5,
      });
    }
  }

  // Combined include node
  let combinedInclude: ViewerCombinedInclude | undefined;
  if (includeNodes.length > 0) {
    const libs = includeNodes.map(n => n.includePath ?? n.name);
    const cmts = includeNodes.map(n => n.includeComment ?? null);
    combinedInclude = {
      id: "n_includes",
      libraries: libs,
      comments: cmts.some(c => c !== null) ? cmts : undefined,
    };
  }

  return {
    name: graph.metadata.name,
    language: graph.metadata.language,
    sourceCode,
    nodes,
    edges,
    combinedInclude,
  };
}

export function exportViewerJson(
  graph: Graph,
  filePath: string,
  sourceCode?: string
): void {
  const data = graphToViewerJson(graph, sourceCode);
  writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
  console.log(`Exported viewer JSON to: ${filePath}`);
}

/**
 * Generate a self-contained HTML viewer file with the graph data embedded inline.
 * No fetch needed — works from file:// and anywhere.
 */
export function exportViewerHtml(
  graph: Graph,
  htmlTemplatePath: string,
  outputPath: string,
  sourceCode?: string
): void {
  const data = graphToViewerJson(graph, sourceCode);
  const json = JSON.stringify(data);
  const { readFileSync } = require("node:fs") as typeof import("node:fs");
  let template = readFileSync(htmlTemplatePath, "utf-8");

  // Inject graph data before the autoLoad script
  const injection = `<script>var GRAPH_DATA = ${json};</script>\n</head>`;
  template = template.replace("</head>", injection);

  writeFileSync(outputPath, template, "utf-8");
  console.log(`Exported self-contained viewer to: ${outputPath}`);
}
