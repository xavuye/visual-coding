// ============================================================================
// SERIALIZATION — save/load graphs as JSON (.vscript files)
// ============================================================================

import {
  Graph,
  Node,
  Edge,
  Pin,
  NodeStatus,
  NodeCategory,
} from "./graph.js";
import { PinType, DataType, PrimitiveType, PassMode } from "./types.js";

/** The on-disk format of a .vscript file */
export interface VScriptFile {
  format: "vscript";
  version: string;
  metadata: {
    name: string;
    description: string;
    language: string;
    createdAt: string;
    modifiedAt: string;
  };
  nodes: SerializedNode[];
  edges: SerializedEdge[];
}

interface SerializedPin {
  id: number;
  name: string;
  direction: "input" | "output";
  pinType: PinType;
  defaultValue?: string;
}

interface SerializedNode {
  id: number;
  name: string;
  category: string;
  status: string;
  inputs: SerializedPin[];
  outputs: SerializedPin[];
  position: { x: number; y: number };
  metadata: Record<string, unknown>;
  rawCode?: string;
  errorMessage?: string;
  errorLines?: { start: number; end: number };
}

interface SerializedEdge {
  id: number;
  sourceNodeId: number;
  sourcePinId: number;
  targetNodeId: number;
  targetPinId: number;
}

// ── Serialize ─────────────────────────────────────────────────────────

export function serializeGraph(graph: Graph): string {
  const file: VScriptFile = {
    format: "vscript",
    version: graph.metadata.version,
    metadata: {
      name: graph.metadata.name,
      description: graph.metadata.description,
      language: graph.metadata.language,
      createdAt: graph.metadata.createdAt,
      modifiedAt: graph.metadata.modifiedAt,
    },
    nodes: [...graph.nodes.values()].map(serializeNode),
    edges: [...graph.edges.values()].map(serializeEdge),
  };
  return JSON.stringify(file, null, 2);
}

function serializeNode(node: Node): SerializedNode {
  return {
    id: node.id,
    name: node.name,
    category: node.category,
    status: node.status,
    inputs: node.inputs.map(serializePin),
    outputs: node.outputs.map(serializePin),
    position: node.position,
    metadata: node.metadata,
    rawCode: node.rawCode,
    errorMessage: node.errorMessage,
    errorLines: node.errorLines,
  };
}

function serializePin(pin: Pin): SerializedPin {
  return {
    id: pin.id,
    name: pin.name,
    direction: pin.direction,
    pinType: pin.pinType,
    defaultValue: pin.defaultValue,
  };
}

function serializeEdge(edge: Edge): SerializedEdge {
  return {
    id: edge.id,
    sourceNodeId: edge.sourceNodeId,
    sourcePinId: edge.sourcePinId,
    targetNodeId: edge.targetNodeId,
    targetPinId: edge.targetPinId,
  };
}

// ── Deserialize ───────────────────────────────────────────────────────

export function deserializeGraph(json: string): Graph | { error: string } {
  let file: VScriptFile;
  try {
    file = JSON.parse(json);
  } catch {
    return { error: "Invalid JSON" };
  }

  if (file.format !== "vscript") {
    return { error: `Unknown format: ${file.format}` };
  }

  const graph = new Graph(file.metadata.name, file.metadata.language);
  graph.metadata.description = file.metadata.description;
  graph.metadata.version = file.version;
  graph.metadata.createdAt = file.metadata.createdAt;
  graph.metadata.modifiedAt = file.metadata.modifiedAt;

  // Restore nodes
  for (const sn of file.nodes) {
    const node: Node = {
      id: sn.id,
      name: sn.name,
      category: sn.category as NodeCategory,
      status: sn.status as NodeStatus,
      inputs: sn.inputs.map(deserializePin),
      outputs: sn.outputs.map(deserializePin),
      position: sn.position,
      metadata: sn.metadata ?? {},
      rawCode: sn.rawCode,
      errorMessage: sn.errorMessage,
      errorLines: sn.errorLines,
    };
    graph.nodes.set(node.id, node);
  }

  // Restore edges
  for (const se of file.edges) {
    const edge: Edge = {
      id: se.id,
      sourceNodeId: se.sourceNodeId,
      sourcePinId: se.sourcePinId,
      targetNodeId: se.targetNodeId,
      targetPinId: se.targetPinId,
    };
    graph.edges.set(edge.id, edge);
  }

  return graph;
}

function deserializePin(sp: SerializedPin): Pin {
  return {
    id: sp.id,
    name: sp.name,
    direction: sp.direction,
    pinType: sp.pinType,
    defaultValue: sp.defaultValue,
  };
}
