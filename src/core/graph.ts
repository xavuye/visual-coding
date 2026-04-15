// ============================================================================
// GRAPH DATA MODEL — nodes, pins, edges, and the graph container
// ============================================================================

import {
  PinType,
  DataType,
  typesCompatible,
  PrimitiveType,
  PassMode,
} from "./types.js";

// ── Unique ID generation ──────────────────────────────────────────────

let _nextId = 1;
export function generateId(): number {
  return _nextId++;
}
export function resetIdCounter(start = 1): void {
  _nextId = start;
}

// ── Pin ───────────────────────────────────────────────────────────────

export type PinDirection = "input" | "output";

export interface Pin {
  id: number;
  name: string;
  direction: PinDirection;
  pinType: PinType;
  defaultValue?: string;  // literal default for unconnected inputs
}

// ── Node Status ───────────────────────────────────────────────────────

export enum NodeStatus {
  Normal = "normal",      // fully parsed, fully editable
  Raw = "raw",            // converted but shown as text block
  Error = "error",        // failed completely — poison node
  Stub = "stub",          // placeholder, not yet implemented
}

// ── Node Categories ───────────────────────────────────────────────────

export enum NodeCategory {
  Function = "function",
  Variable = "variable",
  Operator = "operator",
  Control = "control",       // if, for, while, switch
  IO = "io",                 // read/write file, console
  Literal = "literal",       // constant values
  Comment = "comment",       // annotation-only node
  Container = "container",   // class, struct, namespace wrapper
  Entry = "entry",           // program entry point
  Include = "include",       // #include <...> / library import
  Custom = "custom",
}

/** How an edge should be rendered */
export enum EdgeKind {
  Data = "data",        // data flow wire
  Exec = "exec",        // execution flow
  Call = "call",        // function call arrow
  Include = "include",  // library dependency arrow
}

// ── Node ──────────────────────────────────────────────────────────────

export interface Node {
  id: number;
  name: string;
  category: NodeCategory;
  status: NodeStatus;
  inputs: Pin[];
  outputs: Pin[];

  // Position for UI (not used by core, but stored for serialization)
  position: { x: number; y: number };

  // Metadata
  metadata: Record<string, unknown>;

  // For error/raw nodes — the original source code
  rawCode?: string;
  errorMessage?: string;
  errorLines?: { start: number; end: number };

  // Comment that describes this node (written above it in source)
  attachedComment?: string;

  // True when static analysis shows this node is never called/used
  isDeadCode?: boolean;

  // For function nodes: list of function names this node calls
  calls?: string[];

  // For include nodes: the include path string
  includePath?: string;

  // For include nodes: inline comment on the #include line
  includeComment?: string;
}

// ── Edge ──────────────────────────────────────────────────────────────

export interface Edge {
  id: number;
  sourceNodeId: number;
  sourcePinId: number;
  targetNodeId: number;
  targetPinId: number;
  kind?: EdgeKind;   // optional, defaults to Data
  label?: string;    // optional label shown on the arrow
}

// ── Graph ─────────────────────────────────────────────────────────────

export interface GraphMetadata {
  name: string;
  description: string;
  language: string;       // "cpp", "python", "rust", etc.
  version: string;
  createdAt: string;
  modifiedAt: string;
}

export class Graph {
  metadata: GraphMetadata;
  nodes: Map<number, Node> = new Map();
  edges: Map<number, Edge> = new Map();

  constructor(name: string, language: string) {
    this.metadata = {
      name,
      description: "",
      language,
      version: "0.1.0",
      createdAt: new Date().toISOString(),
      modifiedAt: new Date().toISOString(),
    };
  }

  // ── Node operations ───────────────────────────────────────────────

  addNode(node: Node): Node {
    this.nodes.set(node.id, node);
    this._touch();
    return node;
  }

  removeNode(nodeId: number): boolean {
    // Remove all edges connected to this node
    for (const [edgeId, edge] of this.edges) {
      if (edge.sourceNodeId === nodeId || edge.targetNodeId === nodeId) {
        this.edges.delete(edgeId);
      }
    }
    const removed = this.nodes.delete(nodeId);
    if (removed) this._touch();
    return removed;
  }

  getNode(nodeId: number): Node | undefined {
    return this.nodes.get(nodeId);
  }

  // ── Edge operations ───────────────────────────────────────────────

  /**
   * Connect an output pin to an input pin.
   * Returns the edge if successful, or a string error message.
   */
  connect(
    sourceNodeId: number,
    sourcePinId: number,
    targetNodeId: number,
    targetPinId: number
  ): Edge | string {
    const sourceNode = this.nodes.get(sourceNodeId);
    const targetNode = this.nodes.get(targetNodeId);
    if (!sourceNode) return `Source node ${sourceNodeId} not found`;
    if (!targetNode) return `Target node ${targetNodeId} not found`;

    const sourcePin = sourceNode.outputs.find(p => p.id === sourcePinId);
    const targetPin = targetNode.inputs.find(p => p.id === targetPinId);
    if (!sourcePin) return `Source pin ${sourcePinId} not found on node ${sourceNodeId}`;
    if (!targetPin) return `Target pin ${targetPinId} not found on node ${targetNodeId}`;

    // Prevent self-connection
    if (sourceNodeId === targetNodeId) return "Cannot connect a node to itself";

    // Type compatibility check
    if (sourcePin.pinType.kind !== targetPin.pinType.kind) {
      return "Cannot connect exec pin to data pin";
    }
    if (sourcePin.pinType.kind === "data" && targetPin.pinType.kind === "data") {
      if (!typesCompatible(sourcePin.pinType.dataType, targetPin.pinType.dataType)) {
        return `Type mismatch: cannot connect ${_typeStr(sourcePin.pinType.dataType)} to ${_typeStr(targetPin.pinType.dataType)}`;
      }
    }

    // Prevent duplicate connections
    for (const edge of this.edges.values()) {
      if (
        edge.sourceNodeId === sourceNodeId &&
        edge.sourcePinId === sourcePinId &&
        edge.targetNodeId === targetNodeId &&
        edge.targetPinId === targetPinId
      ) {
        return "Connection already exists";
      }
    }

    // For data input pins — only one incoming connection allowed
    if (targetPin.pinType.kind === "data") {
      for (const edge of this.edges.values()) {
        if (edge.targetNodeId === targetNodeId && edge.targetPinId === targetPinId) {
          return "Input pin already has a connection (disconnect first)";
        }
      }
    }

    const edge: Edge = {
      id: generateId(),
      sourceNodeId,
      sourcePinId,
      targetNodeId,
      targetPinId,
    };
    this.edges.set(edge.id, edge);
    this._touch();
    return edge;
  }

  disconnect(edgeId: number): boolean {
    const removed = this.edges.delete(edgeId);
    if (removed) this._touch();
    return removed;
  }

  /** Get all edges going out of a node */
  getOutgoingEdges(nodeId: number): Edge[] {
    return [...this.edges.values()].filter(e => e.sourceNodeId === nodeId);
  }

  /** Get all edges coming into a node */
  getIncomingEdges(nodeId: number): Edge[] {
    return [...this.edges.values()].filter(e => e.targetNodeId === nodeId);
  }

  // ── Validation ────────────────────────────────────────────────────

  /** Get all error/poison nodes */
  getErrorNodes(): Node[] {
    return [...this.nodes.values()].filter(n => n.status === NodeStatus.Error);
  }

  /** Is the graph in a valid state for code generation? */
  isValid(): boolean {
    return this.getErrorNodes().length === 0;
  }

  /** Check for cycles (would cause infinite loops in generated code) */
  hasCycles(): boolean {
    const sorted = this.topologicalSort();
    return sorted === null;
  }

  // ── Topological Sort ──────────────────────────────────────────────

  /**
   * Returns nodes in dependency order (sources first).
   * Returns null if the graph has cycles.
   */
  topologicalSort(): Node[] | null {
    const inDegree = new Map<number, number>();
    for (const node of this.nodes.values()) {
      inDegree.set(node.id, 0);
    }

    for (const edge of this.edges.values()) {
      inDegree.set(
        edge.targetNodeId,
        (inDegree.get(edge.targetNodeId) ?? 0) + 1
      );
    }

    const queue: number[] = [];
    for (const [nodeId, degree] of inDegree) {
      if (degree === 0) queue.push(nodeId);
    }

    const sorted: Node[] = [];
    while (queue.length > 0) {
      const nodeId = queue.shift()!;
      const node = this.nodes.get(nodeId);
      if (node) sorted.push(node);

      for (const edge of this.edges.values()) {
        if (edge.sourceNodeId === nodeId) {
          const newDegree = (inDegree.get(edge.targetNodeId) ?? 1) - 1;
          inDegree.set(edge.targetNodeId, newDegree);
          if (newDegree === 0) {
            queue.push(edge.targetNodeId);
          }
        }
      }
    }

    if (sorted.length !== this.nodes.size) {
      return null; // cycle detected
    }

    return sorted;
  }

  // ── Call edge helpers ─────────────────────────────────────────────

  /**
   * Add a directed call arrow from caller node to callee node.
   * These are semantic edges (not pin-based) used for visualization.
   */
  addCallEdge(callerNodeId: number, calleeNodeId: number, label?: string): Edge | string {
    const caller = this.nodes.get(callerNodeId);
    const callee = this.nodes.get(calleeNodeId);
    if (!caller) return `Caller node ${callerNodeId} not found`;
    if (!callee) return `Callee node ${calleeNodeId} not found`;

    const edge: Edge = {
      id: generateId(),
      sourceNodeId: callerNodeId,
      sourcePinId: -1,  // -1 = not pin-based
      targetNodeId: calleeNodeId,
      targetPinId: -1,
      kind: EdgeKind.Call,
      label,
    };
    this.edges.set(edge.id, edge);
    this._touch();
    return edge;
  }

  /** Get all nodes that a given node calls */
  getCallees(nodeId: number): Node[] {
    const result: Node[] = [];
    for (const edge of this.edges.values()) {
      if (edge.kind === EdgeKind.Call && edge.sourceNodeId === nodeId) {
        const n = this.nodes.get(edge.targetNodeId);
        if (n) result.push(n);
      }
    }
    return result;
  }

  /** Get all nodes that call a given node */
  getCallers(nodeId: number): Node[] {
    const result: Node[] = [];
    for (const edge of this.edges.values()) {
      if (edge.kind === EdgeKind.Call && edge.targetNodeId === nodeId) {
        const n = this.nodes.get(edge.sourceNodeId);
        if (n) result.push(n);
      }
    }
    return result;
  }

  // ── Dead code analysis ────────────────────────────────────────────

  /**
   * Mark nodes that are never called/reachable from entry points as dead code.
   * Entry points: Entry nodes and any node that is not a function/container.
   * Mutates node.isDeadCode in place.
   */
  markDeadCode(): void {
    // Collect all function/container node names
    const functionNodes = [...this.nodes.values()].filter(
      n => n.category === NodeCategory.Function || n.category === NodeCategory.Container
    );

    if (functionNodes.length === 0) return;

    // BFS from entry nodes and non-function nodes to find reachable functions
    const reachable = new Set<number>();

    // Seed: entry nodes + all non-function nodes call things
    const seeds = [...this.nodes.values()].filter(
      n => n.category === NodeCategory.Entry
        || (n.category !== NodeCategory.Function && n.category !== NodeCategory.Container)
    );

    const queue = seeds.map(n => n.id);
    for (const id of queue) reachable.add(id);

    while (queue.length > 0) {
      const nodeId = queue.shift()!;
      for (const edge of this.edges.values()) {
        if (edge.kind === EdgeKind.Call && edge.sourceNodeId === nodeId) {
          if (!reachable.has(edge.targetNodeId)) {
            reachable.add(edge.targetNodeId);
            queue.push(edge.targetNodeId);
          }
        }
      }
      // Also follow calls declared in metadata
      const node = this.nodes.get(nodeId);
      if (node?.calls) {
        for (const calledName of node.calls) {
          const calledNode = [...this.nodes.values()].find(n => n.name === calledName);
          if (calledNode && !reachable.has(calledNode.id)) {
            reachable.add(calledNode.id);
            queue.push(calledNode.id);
          }
        }
      }
    }

    // Mark unreachable function nodes as dead code
    for (const n of functionNodes) {
      n.isDeadCode = !reachable.has(n.id);
    }

    this._touch();
  }

  // ── Internal ──────────────────────────────────────────────────────

  private _touch(): void {
    this.metadata.modifiedAt = new Date().toISOString();
  }
}

// ── Node Builder (convenience) ────────────────────────────────────────

export class NodeBuilder {
  private _node: Node;

  constructor(name: string, category: NodeCategory) {
    this._node = {
      id: generateId(),
      name,
      category,
      status: NodeStatus.Normal,
      inputs: [],
      outputs: [],
      position: { x: 0, y: 0 },
      metadata: {},
    };
  }

  id(id: number): this { this._node.id = id; return this; }

  position(x: number, y: number): this {
    this._node.position = { x, y };
    return this;
  }

  status(s: NodeStatus): this { this._node.status = s; return this; }

  /** Add an input pin */
  input(name: string, pinType: PinType, defaultValue?: string): this {
    this._node.inputs.push({
      id: generateId(),
      name,
      direction: "input",
      pinType,
      defaultValue,
    });
    return this;
  }

  /** Add an output pin */
  output(name: string, pinType: PinType): this {
    this._node.outputs.push({
      id: generateId(),
      name,
      direction: "output",
      pinType,
    });
    return this;
  }

  /** Add execution input */
  execIn(name = "exec"): this {
    return this.input(name, { kind: "exec" });
  }

  /** Add execution output */
  execOut(name = "then"): this {
    return this.output(name, { kind: "exec" });
  }

  meta(key: string, value: unknown): this {
    this._node.metadata[key] = value;
    return this;
  }

  rawCode(code: string): this {
    this._node.rawCode = code;
    return this;
  }

  error(message: string, lines?: { start: number; end: number }): this {
    this._node.status = NodeStatus.Error;
    this._node.errorMessage = message;
    this._node.errorLines = lines;
    return this;
  }

  /** Attach a comment that describes this node (written above it in source) */
  comment(text: string): this {
    this._node.attachedComment = text;
    return this;
  }

  /** Declare which function names this node calls (for dead-code analysis) */
  calls(names: string[]): this {
    this._node.calls = names;
    return this;
  }

  /** Mark as an include node with a specific path */
  includePath(path: string): this {
    this._node.includePath = path;
    return this;
  }

  build(): Node {
    return this._node;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────

function _typeStr(dt: DataType): string {
  let s = dt.customTypeName ?? dt.primitive;
  if (dt.passMode === PassMode.Reference) s += "&";
  if (dt.passMode === PassMode.Pointer) s += "*";
  return s;
}
