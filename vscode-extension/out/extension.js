"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);
var vscode = __toESM(require("vscode"));
var path = __toESM(require("path"));
var fs = __toESM(require("fs"));

// ../src/core/types.ts
function typesCompatible(source, target) {
  if (source.primitive === target.primitive && source.passMode === target.passMode && source.isConst === target.isConst && source.isArray === target.isArray) {
    return true;
  }
  const numericOrder = [
    "bool" /* Bool */,
    "char" /* Char */,
    "int" /* Int */,
    "float" /* Float */,
    "double" /* Double */
  ];
  const srcIdx = numericOrder.indexOf(source.primitive);
  const tgtIdx = numericOrder.indexOf(target.primitive);
  if (srcIdx !== -1 && tgtIdx !== -1 && srcIdx <= tgtIdx) {
    return true;
  }
  return false;
}
function typeToString(dt) {
  let s = "";
  if (dt.isConst) s += "const ";
  s += dt.customTypeName ?? dt.primitive;
  if (dt.templateArgs && dt.templateArgs.length > 0) {
    s += "<" + dt.templateArgs.map(typeToString).join(", ") + ">";
  }
  if (dt.isArray) {
    s += dt.arraySize !== void 0 ? `[${dt.arraySize}]` : "[]";
  }
  if (dt.passMode === "reference" /* Reference */) s += "&";
  if (dt.passMode === "pointer" /* Pointer */) s += "*";
  return s;
}

// ../src/core/graph.ts
var _nextId = 1;
function generateId() {
  return _nextId++;
}
var Graph = class {
  metadata;
  nodes = /* @__PURE__ */ new Map();
  edges = /* @__PURE__ */ new Map();
  constructor(name, language) {
    this.metadata = {
      name,
      description: "",
      language,
      version: "0.1.0",
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      modifiedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  // ── Node operations ───────────────────────────────────────────────
  addNode(node) {
    this.nodes.set(node.id, node);
    this._touch();
    return node;
  }
  removeNode(nodeId) {
    for (const [edgeId, edge] of this.edges) {
      if (edge.sourceNodeId === nodeId || edge.targetNodeId === nodeId) {
        this.edges.delete(edgeId);
      }
    }
    const removed = this.nodes.delete(nodeId);
    if (removed) this._touch();
    return removed;
  }
  getNode(nodeId) {
    return this.nodes.get(nodeId);
  }
  // ── Edge operations ───────────────────────────────────────────────
  /**
   * Connect an output pin to an input pin.
   * Returns the edge if successful, or a string error message.
   */
  connect(sourceNodeId, sourcePinId, targetNodeId, targetPinId) {
    const sourceNode = this.nodes.get(sourceNodeId);
    const targetNode = this.nodes.get(targetNodeId);
    if (!sourceNode) return `Source node ${sourceNodeId} not found`;
    if (!targetNode) return `Target node ${targetNodeId} not found`;
    const sourcePin = sourceNode.outputs.find((p) => p.id === sourcePinId);
    const targetPin = targetNode.inputs.find((p) => p.id === targetPinId);
    if (!sourcePin) return `Source pin ${sourcePinId} not found on node ${sourceNodeId}`;
    if (!targetPin) return `Target pin ${targetPinId} not found on node ${targetNodeId}`;
    if (sourceNodeId === targetNodeId) return "Cannot connect a node to itself";
    if (sourcePin.pinType.kind !== targetPin.pinType.kind) {
      return "Cannot connect exec pin to data pin";
    }
    if (sourcePin.pinType.kind === "data" && targetPin.pinType.kind === "data") {
      if (!typesCompatible(sourcePin.pinType.dataType, targetPin.pinType.dataType)) {
        return `Type mismatch: cannot connect ${_typeStr(sourcePin.pinType.dataType)} to ${_typeStr(targetPin.pinType.dataType)}`;
      }
    }
    for (const edge2 of this.edges.values()) {
      if (edge2.sourceNodeId === sourceNodeId && edge2.sourcePinId === sourcePinId && edge2.targetNodeId === targetNodeId && edge2.targetPinId === targetPinId) {
        return "Connection already exists";
      }
    }
    if (targetPin.pinType.kind === "data") {
      for (const edge2 of this.edges.values()) {
        if (edge2.targetNodeId === targetNodeId && edge2.targetPinId === targetPinId) {
          return "Input pin already has a connection (disconnect first)";
        }
      }
    }
    const edge = {
      id: generateId(),
      sourceNodeId,
      sourcePinId,
      targetNodeId,
      targetPinId
    };
    this.edges.set(edge.id, edge);
    this._touch();
    return edge;
  }
  disconnect(edgeId) {
    const removed = this.edges.delete(edgeId);
    if (removed) this._touch();
    return removed;
  }
  /** Get all edges going out of a node */
  getOutgoingEdges(nodeId) {
    return [...this.edges.values()].filter((e) => e.sourceNodeId === nodeId);
  }
  /** Get all edges coming into a node */
  getIncomingEdges(nodeId) {
    return [...this.edges.values()].filter((e) => e.targetNodeId === nodeId);
  }
  // ── Validation ────────────────────────────────────────────────────
  /** Get all error/poison nodes */
  getErrorNodes() {
    return [...this.nodes.values()].filter((n) => n.status === "error" /* Error */);
  }
  /** Is the graph in a valid state for code generation? */
  isValid() {
    return this.getErrorNodes().length === 0;
  }
  /** Check for cycles (would cause infinite loops in generated code) */
  hasCycles() {
    const sorted = this.topologicalSort();
    return sorted === null;
  }
  // ── Topological Sort ──────────────────────────────────────────────
  /**
   * Returns nodes in dependency order (sources first).
   * Returns null if the graph has cycles.
   */
  topologicalSort() {
    const inDegree = /* @__PURE__ */ new Map();
    for (const node of this.nodes.values()) {
      inDegree.set(node.id, 0);
    }
    for (const edge of this.edges.values()) {
      inDegree.set(
        edge.targetNodeId,
        (inDegree.get(edge.targetNodeId) ?? 0) + 1
      );
    }
    const queue = [];
    for (const [nodeId, degree] of inDegree) {
      if (degree === 0) queue.push(nodeId);
    }
    const sorted = [];
    while (queue.length > 0) {
      const nodeId = queue.shift();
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
      return null;
    }
    return sorted;
  }
  // ── Call edge helpers ─────────────────────────────────────────────
  /**
   * Add a directed call arrow from caller node to callee node.
   * These are semantic edges (not pin-based) used for visualization.
   */
  addCallEdge(callerNodeId, calleeNodeId, label) {
    const caller = this.nodes.get(callerNodeId);
    const callee = this.nodes.get(calleeNodeId);
    if (!caller) return `Caller node ${callerNodeId} not found`;
    if (!callee) return `Callee node ${calleeNodeId} not found`;
    const edge = {
      id: generateId(),
      sourceNodeId: callerNodeId,
      sourcePinId: -1,
      // -1 = not pin-based
      targetNodeId: calleeNodeId,
      targetPinId: -1,
      kind: "call" /* Call */,
      label
    };
    this.edges.set(edge.id, edge);
    this._touch();
    return edge;
  }
  /** Get all nodes that a given node calls */
  getCallees(nodeId) {
    const result = [];
    for (const edge of this.edges.values()) {
      if (edge.kind === "call" /* Call */ && edge.sourceNodeId === nodeId) {
        const n = this.nodes.get(edge.targetNodeId);
        if (n) result.push(n);
      }
    }
    return result;
  }
  /** Get all nodes that call a given node */
  getCallers(nodeId) {
    const result = [];
    for (const edge of this.edges.values()) {
      if (edge.kind === "call" /* Call */ && edge.targetNodeId === nodeId) {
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
  markDeadCode() {
    const functionNodes = [...this.nodes.values()].filter(
      (n) => n.category === "function" /* Function */ || n.category === "container" /* Container */
    );
    if (functionNodes.length === 0) return;
    const reachable = /* @__PURE__ */ new Set();
    const seeds = [...this.nodes.values()].filter(
      (n) => n.category === "entry" /* Entry */ || n.category !== "function" /* Function */ && n.category !== "container" /* Container */
    );
    const queue = seeds.map((n) => n.id);
    for (const id of queue) reachable.add(id);
    while (queue.length > 0) {
      const nodeId = queue.shift();
      for (const edge of this.edges.values()) {
        if (edge.kind === "call" /* Call */ && edge.sourceNodeId === nodeId) {
          if (!reachable.has(edge.targetNodeId)) {
            reachable.add(edge.targetNodeId);
            queue.push(edge.targetNodeId);
          }
        }
      }
      const node = this.nodes.get(nodeId);
      if (node?.calls) {
        for (const calledName of node.calls) {
          const calledNode = [...this.nodes.values()].find((n) => n.name === calledName);
          if (calledNode && !reachable.has(calledNode.id)) {
            reachable.add(calledNode.id);
            queue.push(calledNode.id);
          }
        }
      }
    }
    for (const n of functionNodes) {
      n.isDeadCode = !reachable.has(n.id);
    }
    this._touch();
  }
  // ── Internal ──────────────────────────────────────────────────────
  _touch() {
    this.metadata.modifiedAt = (/* @__PURE__ */ new Date()).toISOString();
  }
};
var NodeBuilder = class {
  _node;
  constructor(name, category) {
    this._node = {
      id: generateId(),
      name,
      category,
      status: "normal" /* Normal */,
      inputs: [],
      outputs: [],
      position: { x: 0, y: 0 },
      metadata: {}
    };
  }
  id(id) {
    this._node.id = id;
    return this;
  }
  position(x, y) {
    this._node.position = { x, y };
    return this;
  }
  status(s) {
    this._node.status = s;
    return this;
  }
  /** Add an input pin */
  input(name, pinType, defaultValue) {
    this._node.inputs.push({
      id: generateId(),
      name,
      direction: "input",
      pinType,
      defaultValue
    });
    return this;
  }
  /** Add an output pin */
  output(name, pinType) {
    this._node.outputs.push({
      id: generateId(),
      name,
      direction: "output",
      pinType
    });
    return this;
  }
  /** Add execution input */
  execIn(name = "exec") {
    return this.input(name, { kind: "exec" });
  }
  /** Add execution output */
  execOut(name = "then") {
    return this.output(name, { kind: "exec" });
  }
  meta(key, value) {
    this._node.metadata[key] = value;
    return this;
  }
  rawCode(code) {
    this._node.rawCode = code;
    return this;
  }
  error(message, lines) {
    this._node.status = "error" /* Error */;
    this._node.errorMessage = message;
    this._node.errorLines = lines;
    return this;
  }
  /** Attach a comment that describes this node (written above it in source) */
  comment(text) {
    this._node.attachedComment = text;
    return this;
  }
  /** Declare which function names this node calls (for dead-code analysis) */
  calls(names) {
    this._node.calls = names;
    return this;
  }
  /** Mark as an include node with a specific path */
  includePath(path2) {
    this._node.includePath = path2;
    return this;
  }
  build() {
    return this._node;
  }
};
function _typeStr(dt) {
  let s = dt.customTypeName ?? dt.primitive;
  if (dt.passMode === "reference" /* Reference */) s += "&";
  if (dt.passMode === "pointer" /* Pointer */) s += "*";
  return s;
}

// ../src/core/emitter.ts
var LanguageEmitter = class {
  /**
   * Generate complete source code from a graph.
   */
  emit(graph) {
    const errors = [];
    const warnings = [];
    const errorNodes = graph.getErrorNodes();
    if (errorNodes.length > 0) {
      for (const node of errorNodes) {
        errors.push({
          nodeId: node.id,
          message: node.errorMessage ?? "Unknown error",
          severity: "error"
        });
      }
      return {
        success: false,
        code: "",
        errors,
        warnings: ["Graph contains error nodes. Fix them before generating code."]
      };
    }
    const sorted = graph.topologicalSort();
    if (!sorted) {
      return {
        success: false,
        code: "",
        errors: [{ nodeId: -1, message: "Graph contains cycles", severity: "error" }],
        warnings: []
      };
    }
    const lines = [];
    const preamble = this.emitPreamble(graph);
    if (preamble) lines.push(preamble);
    for (const node of sorted) {
      const nodeCode = this.emitNode(node, graph);
      if (nodeCode.error) {
        errors.push({
          nodeId: node.id,
          message: nodeCode.error,
          severity: "error"
        });
      }
      if (nodeCode.code) {
        lines.push(nodeCode.code);
      }
    }
    const postamble = this.emitPostamble(graph);
    if (postamble) lines.push(postamble);
    return {
      success: errors.length === 0,
      code: lines.join("\n"),
      errors,
      warnings
    };
  }
  /** Emit file header — includes, imports, using statements */
  emitPreamble(_graph) {
    return null;
  }
  /** Emit file footer — closing brackets, etc. */
  emitPostamble(_graph) {
    return null;
  }
};

// ../src/core/registry.ts
var registry = /* @__PURE__ */ new Map();
function registerLanguage(emitter) {
  registry.set(emitter.languageId, emitter);
}

// ../languages/cpp/parser.ts
function extractCalls(bodyLines) {
  const calls = /* @__PURE__ */ new Set();
  const callRe = /\b([a-zA-Z_]\w*)\s*\(/g;
  const skip = /* @__PURE__ */ new Set([
    "if",
    "while",
    "for",
    "switch",
    "catch",
    "sizeof",
    "alignof",
    "return",
    "new",
    "delete",
    "throw"
  ]);
  for (const line of bodyLines) {
    let m;
    callRe.lastIndex = 0;
    while ((m = callRe.exec(line)) !== null) {
      const name = m[1];
      if (!skip.has(name)) calls.add(name);
    }
  }
  return [...calls];
}
var TYPE_MAP = {
  void: "void" /* Void */,
  bool: "bool" /* Bool */,
  int: "int" /* Int */,
  float: "float" /* Float */,
  double: "double" /* Double */,
  char: "char" /* Char */,
  string: "string" /* String */,
  "std::string": "string" /* String */
};
function parseCppType(typeStr) {
  const trimmed = typeStr.trim();
  let isConst = false;
  let passMode = "value" /* Value */;
  let cleaned = trimmed;
  if (cleaned.startsWith("const ")) {
    isConst = true;
    cleaned = cleaned.slice(6).trim();
  }
  if (cleaned.endsWith("*")) {
    passMode = "pointer" /* Pointer */;
    cleaned = cleaned.slice(0, -1).trim();
  } else if (cleaned.endsWith("&")) {
    passMode = "reference" /* Reference */;
    cleaned = cleaned.slice(0, -1).trim();
  }
  const primitive = TYPE_MAP[cleaned] ?? "int" /* Int */;
  const isCustom = !(cleaned in TYPE_MAP);
  return {
    primitive,
    passMode,
    isConst,
    isArray: false,
    customTypeName: isCustom ? cleaned : void 0
  };
}
function parseCpp(sourceCode) {
  const graph = new Graph("Parsed Graph", "cpp");
  const errors = [];
  const warnings = [];
  const lines = sourceCode.split("\n");
  let i = 0;
  let posY = 0;
  let pendingComment = null;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line === "") {
      pendingComment = null;
      i++;
      continue;
    }
    const includeMatch = line.match(/^#include\s*[<"]([^>"]+)[>"]/);
    if (includeMatch) {
      const includePath = includeMatch[1];
      const includeNode = new NodeBuilder(includePath, "include" /* Include */).position(0, posY).includePath(includePath).build();
      const afterInclude = line.replace(/^#include\s*[<"][^>"]+[>"]\s*/, "");
      const inlineCommentMatch = afterInclude.match(/^\/\/\s*(.*)/);
      if (inlineCommentMatch) {
        includeNode.includeComment = inlineCommentMatch[1].trimEnd();
      }
      if (pendingComment) {
        includeNode.attachedComment = pendingComment;
        pendingComment = null;
      }
      graph.addNode(includeNode);
      i++;
      posY += 60;
      continue;
    }
    if (line.startsWith("#")) {
      i++;
      continue;
    }
    if (line.startsWith("using ")) {
      i++;
      continue;
    }
    if (line.startsWith("//")) {
      const commentText = line.slice(2).trim();
      pendingComment = pendingComment ? pendingComment + "\n" + commentText : commentText;
      i++;
      continue;
    }
    if (line.startsWith("/*")) {
      const commentLines = [];
      while (i < lines.length && !lines[i].includes("*/")) {
        commentLines.push(lines[i].replace(/^\/\*+/, "").trim());
        i++;
      }
      if (i < lines.length) {
        commentLines.push(lines[i].replace(/\*+\/.*$/, "").trim());
        i++;
      }
      pendingComment = commentLines.filter(Boolean).join("\n");
      continue;
    }
    let matched = false;
    const funcMatch = tryParseFunction(lines, i);
    if (funcMatch) {
      const node = buildFunctionNode(funcMatch, posY);
      if (pendingComment) {
        node.attachedComment = pendingComment;
        pendingComment = null;
      }
      graph.addNode(node);
      i = funcMatch.endLine + 1;
      posY += 120;
      matched = true;
    }
    if (!matched) {
      const classMatch = tryParseClass(lines, i);
      if (classMatch) {
        const node = buildClassNode(classMatch, posY);
        if (pendingComment) {
          node.attachedComment = pendingComment;
          pendingComment = null;
        }
        graph.addNode(node);
        i = classMatch.endLine + 1;
        posY += 150;
        matched = true;
      }
    }
    if (!matched) {
      const varMatch = tryParseVariable(line);
      if (varMatch) {
        const node = buildVariableNode(varMatch, posY, i);
        if (pendingComment) {
          node.attachedComment = pendingComment;
          pendingComment = null;
        }
        graph.addNode(node);
        i++;
        posY += 80;
        matched = true;
      }
    }
    if (!matched) {
      const controlMatch = tryParseControl(lines, i);
      if (controlMatch) {
        const node = buildControlNode(controlMatch, posY);
        if (pendingComment) {
          node.attachedComment = pendingComment;
          pendingComment = null;
        }
        graph.addNode(node);
        i = controlMatch.endLine + 1;
        posY += 120;
        matched = true;
      }
    }
    if (!matched) {
      const exprMatch = tryParseExpression(line);
      if (exprMatch) {
        const node = buildExpressionNode(exprMatch, posY, i);
        if (pendingComment) {
          node.attachedComment = pendingComment;
          pendingComment = null;
        }
        graph.addNode(node);
        i++;
        posY += 80;
        matched = true;
      }
    }
    if (!matched) {
      const errorEnd = findBlockEnd(lines, i);
      const rawCode = lines.slice(i, errorEnd + 1).join("\n");
      const errorNode = new NodeBuilder("Parse Error", "custom" /* Custom */).position(0, posY).error(`Could not parse code at lines ${i + 1}-${errorEnd + 1}`, {
        start: i + 1,
        end: errorEnd + 1
      }).rawCode(rawCode).build();
      if (pendingComment) {
        errorNode.attachedComment = pendingComment;
        pendingComment = null;
      }
      graph.addNode(errorNode);
      errors.push({
        line: i + 1,
        endLine: errorEnd + 1,
        message: `Could not parse code`,
        rawCode
      });
      i = errorEnd + 1;
      posY += 100;
    }
  }
  return { graph, errors, warnings };
}
function tryParseFunction(lines, startIdx) {
  const line = lines[startIdx].trim();
  const match = line.match(
    /^([\w:<>&*\s]+?)\s+(\w+)\s*\(([^)]*)\)\s*(const)?\s*\{?\s*$/
  );
  if (!match) return null;
  const returnType = match[1].trim();
  const name = match[2];
  const paramStr = match[3].trim();
  const reserved = ["if", "else", "while", "for", "switch", "return", "class", "struct", "namespace"];
  if (reserved.includes(name)) return null;
  const params = [];
  if (paramStr) {
    for (const p of paramStr.split(",")) {
      const pt = p.trim();
      const lastSpace = pt.lastIndexOf(" ");
      if (lastSpace > 0) {
        params.push({
          type: pt.slice(0, lastSpace).trim(),
          name: pt.slice(lastSpace + 1).trim()
        });
      }
    }
  }
  let braceOpen = line.includes("{");
  if (!braceOpen) {
    if (startIdx + 1 < lines.length && lines[startIdx + 1].trim() === "{") {
      braceOpen = true;
    } else {
      return null;
    }
  }
  const endLine = findMatchingBrace(lines, startIdx);
  if (endLine === -1) return null;
  const bodyStart = braceOpen ? startIdx + 1 : startIdx + 2;
  const body = lines.slice(bodyStart, endLine).map((l) => l.trim()).filter((l) => l !== "");
  return { returnType, name, params, body, startLine: startIdx, endLine };
}
function tryParseClass(lines, startIdx) {
  const line = lines[startIdx].trim();
  const match = line.match(/^(class|struct|namespace)\s+(\w+)\s*(?::\s*(?:public|private|protected)\s+(\w+))?\s*\{?\s*$/);
  if (!match) return null;
  const type = match[1];
  const name = match[2];
  const baseClass = match[3];
  const endLine = findMatchingBrace(lines, startIdx);
  if (endLine === -1) return null;
  const bodyStart = startIdx + 1;
  const body = lines.slice(bodyStart, endLine).map((l) => l.trim()).filter((l) => l !== "");
  return { type, name, baseClass, body, startLine: startIdx, endLine };
}
function tryParseVariable(line) {
  const match = line.match(
    /^(const\s+)?([\w:<>&*]+)\s+(\w+)\s*(?:=\s*(.+?))?\s*;\s*$/
  );
  if (!match) return null;
  const isConst = !!match[1];
  const type = match[2];
  const name = match[3];
  const value = match[4]?.trim();
  const reserved = ["return", "break", "continue", "delete", "new", "throw"];
  if (reserved.includes(type)) return null;
  return { type, name, value, isConst };
}
function tryParseControl(lines, startIdx) {
  const line = lines[startIdx].trim();
  let match = line.match(/^if\s*\((.+)\)\s*\{?\s*$/);
  if (match) {
    const endLine = findMatchingBrace(lines, startIdx);
    if (endLine === -1) return null;
    const body = lines.slice(startIdx + 1, endLine).map((l) => l.trim()).filter((l) => l !== "");
    let elseBody;
    if (endLine + 1 < lines.length) {
      const elseLine = lines[endLine + 1]?.trim();
      if (elseLine && (elseLine.startsWith("} else") || elseLine === "else {" || elseLine === "else{")) {
        const elseEnd = findMatchingBrace(lines, endLine + 1);
        if (elseEnd !== -1) {
          elseBody = lines.slice(endLine + 2, elseEnd).map((l) => l.trim()).filter((l) => l !== "");
          return {
            controlType: "if",
            condition: match[1],
            body,
            elseBody,
            startLine: startIdx,
            endLine: elseEnd
          };
        }
      }
    }
    return { controlType: "if", condition: match[1], body, startLine: startIdx, endLine };
  }
  match = line.match(/^for\s*\((.+?);(.+?);(.+?)\)\s*\{?\s*$/);
  if (match) {
    const endLine = findMatchingBrace(lines, startIdx);
    if (endLine === -1) return null;
    const body = lines.slice(startIdx + 1, endLine).map((l) => l.trim()).filter((l) => l !== "");
    return {
      controlType: "for",
      condition: match[2].trim(),
      init: match[1].trim(),
      increment: match[3].trim(),
      body,
      startLine: startIdx,
      endLine
    };
  }
  match = line.match(/^while\s*\((.+)\)\s*\{?\s*$/);
  if (match) {
    const endLine = findMatchingBrace(lines, startIdx);
    if (endLine === -1) return null;
    const body = lines.slice(startIdx + 1, endLine).map((l) => l.trim()).filter((l) => l !== "");
    return { controlType: "while", condition: match[1], body, startLine: startIdx, endLine };
  }
  match = line.match(/^switch\s*\((.+)\)\s*\{?\s*$/);
  if (match) {
    const endLine = findMatchingBrace(lines, startIdx);
    if (endLine === -1) return null;
    const body = lines.slice(startIdx + 1, endLine).map((l) => l.trim()).filter((l) => l !== "");
    return { controlType: "switch", condition: match[1], body, startLine: startIdx, endLine };
  }
  return null;
}
function tryParseExpression(line) {
  let match = line.match(/^std::cout\s*<<\s*(.+?)\s*;$/);
  if (match) return { type: "cout", value: match[1].replace(/\s*<<\s*std::endl$/, "") };
  match = line.match(/^std::cin\s*>>\s*(\w+)\s*;$/);
  if (match) return { type: "cin", value: match[1] };
  match = line.match(/^return\s*(.*?)\s*;$/);
  if (match) return { type: "return", value: match[1] };
  match = line.match(/^(\w+)\s*\(([^)]*)\)\s*;$/);
  if (match) return { type: "call", value: line };
  return null;
}
function buildFunctionNode(m, posY) {
  const builder = new NodeBuilder(m.name, "function" /* Function */).position(0, posY).execIn().execOut();
  for (const p of m.params) {
    const dt = parseCppType(p.type);
    builder.input(p.name, { kind: "data", dataType: dt });
  }
  const returnDt = parseCppType(m.returnType);
  if (returnDt.primitive !== "void" /* Void */) {
    builder.output("return", { kind: "data", dataType: returnDt });
  }
  builder.meta("body", m.body);
  const calledFunctions = extractCalls(m.body);
  if (calledFunctions.length > 0) {
    builder.calls(calledFunctions);
  }
  if (m.name === "main") {
    const node = builder.build();
    node.category = "entry" /* Entry */;
    if (m.params.length > 0) {
      node.metadata["useArgs"] = true;
    }
    return node;
  }
  return builder.build();
}
function buildClassNode(m, posY) {
  const builder = new NodeBuilder(m.name, "container" /* Container */).position(0, posY).meta("containerType", m.type).meta("body", m.body);
  if (m.baseClass) {
    builder.meta("baseClass", m.baseClass);
  }
  return builder.build();
}
function buildVariableNode(m, posY, lineNum) {
  const dt = parseCppType((m.isConst ? "const " : "") + m.type);
  const builder = new NodeBuilder(m.name, "variable" /* Variable */).position(0, posY).output("value", { kind: "data", dataType: dt }).meta("varName", m.name);
  if (m.value !== void 0) {
    builder.meta("value", m.value);
  }
  return builder.build();
}
function buildControlNode(m, posY) {
  const builder = new NodeBuilder(m.controlType, "control" /* Control */).position(0, posY).execIn().execOut().meta("controlType", m.controlType).meta("condition", m.condition).meta("body", m.body);
  if (m.init) builder.meta("init", m.init);
  if (m.increment) builder.meta("increment", m.increment);
  if (m.elseBody) builder.meta("elseBody", m.elseBody);
  return builder.build();
}
function buildExpressionNode(m, posY, lineNum) {
  switch (m.type) {
    case "cout":
      return new NodeBuilder("Console Output", "io" /* IO */).position(0, posY).execIn().execOut().meta("ioType", "cout").meta("value", m.value).build();
    case "cin":
      return new NodeBuilder("Console Input", "io" /* IO */).position(0, posY).execIn().execOut().meta("ioType", "cin").meta("variable", m.value).build();
    case "return":
      return new NodeBuilder("Return", "function" /* Function */).position(0, posY).execIn().meta("body", [`return ${m.value};`]).build();
    case "call":
      return new NodeBuilder("Function Call", "custom" /* Custom */).position(0, posY).execIn().execOut().rawCode(m.value).build();
  }
}
function findMatchingBrace(lines, startIdx) {
  let depth = 0;
  for (let i = startIdx; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === "{") depth++;
      if (ch === "}") {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}
function findBlockEnd(lines, startIdx) {
  const line = lines[startIdx];
  if (line.includes("{")) {
    const end = findMatchingBrace(lines, startIdx);
    return end !== -1 ? end : startIdx;
  }
  return startIdx;
}

// ../src/viewer-export.ts
var COLORS = {
  normal: { color: "#4A90D9", fill: "#EAF4FB" },
  raw: { color: "#E67E22", fill: "#FEF5EC" },
  error: { color: "#C0392B", fill: "#FDEDEC" },
  stub: { color: "#95A5A6", fill: "#F2F3F4" },
  dead: { color: "#BDC3C7", fill: "#FFFFFF" },
  include: { color: "#9B59B6", fill: "#F5EEF8" }
};
var EDGE_COLORS = {
  data: "#555555",
  exec: "#2E86C1",
  call: "#1A5276",
  include: "#7D3C98"
};
function nodeColorKey(node) {
  if (node.isDeadCode) return "dead";
  if (node.category === "include" /* Include */) return "include";
  switch (node.status) {
    case "error" /* Error */:
      return "error";
    case "raw" /* Raw */:
      return "raw";
    case "stub" /* Stub */:
      return "stub";
    default:
      return "normal";
  }
}
function extractReturnExpr(node) {
  const body = node.metadata["body"];
  if (!body) return null;
  for (const line of body) {
    const m = line.match(/^\s*return\s+(.+?)\s*;?\s*$/);
    if (m) return m[1];
  }
  return null;
}
function pinToViewer(p) {
  return {
    id: p.id,
    name: p.name,
    direction: p.direction,
    kind: p.pinType.kind,
    typeLabel: p.pinType.kind === "data" ? typeToString(p.pinType.dataType) : "exec"
  };
}
function graphToViewerJson(graph, sourceCode) {
  const nodes = [];
  const edges = [];
  const includeNodes = [];
  for (const node of graph.nodes.values()) {
    if (node.category === "include" /* Include */) {
      includeNodes.push(node);
      continue;
    }
    const ck = nodeColorKey(node);
    const { color, fill } = COLORS[ck];
    const catLabel = node.category === "entry" /* Entry */ ? "FUNCTION" : node.category.toUpperCase();
    let borderStyle = "solid";
    if (node.isDeadCode || node.status === "stub" /* Stub */) borderStyle = "dashed";
    if (node.status === "error" /* Error */) borderStyle = "bold";
    const body = node.metadata["body"];
    const expandableBody = body?.filter((l) => !/^\s*return\b/.test(l));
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
      isEntry: node.category === "entry" /* Entry */,
      errorMessage: node.errorMessage,
      errorLines: node.errorLines,
      bodyLines: expandableBody && expandableBody.length > 0 ? expandableBody : void 0,
      returnExpr: extractReturnExpr(node) ?? void 0,
      calls: node.calls,
      position: node.position,
      metadata: node.metadata
    });
  }
  for (const edge of graph.edges.values()) {
    const src = graph.nodes.get(edge.sourceNodeId);
    const tgt = graph.nodes.get(edge.targetNodeId);
    if (!src || !tgt) continue;
    let kind = edge.kind ?? "data" /* Data */;
    let edgeColor = EDGE_COLORS[kind] ?? EDGE_COLORS.data;
    let style = "solid";
    let width = 1;
    let label = "";
    if (edge.sourcePinId !== -1 && edge.targetPinId !== -1) {
      const srcPin = src.outputs.find((p) => p.id === edge.sourcePinId);
      if (srcPin?.pinType.kind === "exec") {
        edgeColor = EDGE_COLORS.exec;
        style = "solid";
        width = 2;
        label = "exec";
      } else if (srcPin?.pinType.kind === "data") {
        label = typeToString(srcPin.pinType.dataType);
      }
    }
    if (kind === "call" /* Call */) {
      edgeColor = EDGE_COLORS.call;
      style = "dashed";
      width = 1.5;
      label = edge.label ?? "calls";
    }
    if (kind === "include" /* Include */) {
      edgeColor = EDGE_COLORS.include;
      style = "dotted";
      label = "uses";
    }
    edges.push({
      id: `e${edge.id}`,
      from: `n${edge.sourceNodeId}`,
      to: `n${edge.targetNodeId}`,
      fromPin: edge.sourcePinId !== -1 ? edge.sourcePinId : void 0,
      toPin: edge.targetPinId !== -1 ? edge.targetPinId : void 0,
      kind,
      label,
      color: edgeColor,
      style,
      width
    });
  }
  const explicitCallPairs = /* @__PURE__ */ new Set();
  for (const edge of graph.edges.values()) {
    if (edge.kind === "call" /* Call */) {
      explicitCallPairs.add(`${edge.sourceNodeId}->${edge.targetNodeId}`);
    }
  }
  for (const node of graph.nodes.values()) {
    if (!node.calls) continue;
    for (const calledName of node.calls) {
      const callee = [...graph.nodes.values()].find((n) => n.name === calledName);
      if (!callee) continue;
      const key = `${node.id}->${callee.id}`;
      if (explicitCallPairs.has(key)) continue;
      edges.push({
        id: `call_${node.id}_${callee.id}`,
        from: `n${node.id}`,
        to: `n${callee.id}`,
        kind: "call" /* Call */,
        label: "calls",
        color: EDGE_COLORS.call,
        style: "dashed",
        width: 1.5
      });
    }
  }
  let combinedInclude;
  if (includeNodes.length > 0) {
    const libs = includeNodes.map((n) => n.includePath ?? n.name);
    const cmts = includeNodes.map((n) => n.includeComment ?? null);
    combinedInclude = {
      id: "n_includes",
      libraries: libs,
      comments: cmts.some((c) => c !== null) ? cmts : void 0
    };
  }
  return {
    name: graph.metadata.name,
    language: graph.metadata.language,
    sourceCode,
    nodes,
    edges,
    combinedInclude
  };
}

// ../languages/cpp/emitter.ts
function cppTypeString(dt) {
  let base;
  switch (dt.primitive) {
    case "void" /* Void */:
      base = "void";
      break;
    case "bool" /* Bool */:
      base = "bool";
      break;
    case "int" /* Int */:
      base = "int";
      break;
    case "float" /* Float */:
      base = "float";
      break;
    case "double" /* Double */:
      base = "double";
      break;
    case "char" /* Char */:
      base = "char";
      break;
    case "string" /* String */:
      base = "std::string";
      break;
    default:
      base = dt.customTypeName ?? "auto";
  }
  if (dt.templateArgs && dt.templateArgs.length > 0) {
    base += "<" + dt.templateArgs.map(cppTypeString).join(", ") + ">";
  }
  if (dt.isConst) base = "const " + base;
  if (dt.isArray) {
    base = dt.arraySize !== void 0 ? `std::array<${base}, ${dt.arraySize}>` : `std::vector<${base}>`;
  }
  if (dt.passMode === "reference" /* Reference */) base += "&";
  if (dt.passMode === "pointer" /* Pointer */) base += "*";
  return base;
}
var CppEmitter = class extends LanguageEmitter {
  languageId = "cpp";
  fileExtension = ".cpp";
  displayName = "C++";
  _indent = 0;
  _line(text) {
    return "    ".repeat(this._indent) + text;
  }
  // ── Preamble ────────────────────────────────────────────────────────
  emitPreamble(graph) {
    const includes = /* @__PURE__ */ new Set();
    includes.add("<iostream>");
    for (const node of graph.nodes.values()) {
      if (node.category === "include" /* Include */ && node.includePath) {
        const p = node.includePath;
        includes.add(p.startsWith("<") ? p : `<${p}>`);
      }
      for (const pin of [...node.inputs, ...node.outputs]) {
        if (pin.pinType.kind === "data") {
          const dt = pin.pinType.dataType;
          if (dt.primitive === "string" /* String */) includes.add("<string>");
          if (dt.isArray && dt.arraySize !== void 0) includes.add("<array>");
          if (dt.isArray && dt.arraySize === void 0) includes.add("<vector>");
        }
      }
      const customIncludes = node.metadata["includes"];
      if (Array.isArray(customIncludes)) {
        for (const inc of customIncludes) {
          if (typeof inc === "string") includes.add(inc);
        }
      }
    }
    const lines = [
      "// Generated by Visual Scripting Engine",
      "// Language: C++",
      "",
      ...[...includes].sort().map((i) => `#include ${i}`),
      ""
    ];
    return lines.join("\n");
  }
  // ── Node Emission ───────────────────────────────────────────────────
  emitNode(node, graph) {
    if (node.status === "error" /* Error */) {
      return {
        code: this._line(`// \u26A0\uFE0F ERROR NODE: ${node.errorMessage ?? "unknown error"}`),
        error: node.errorMessage
      };
    }
    if (node.status === "raw" /* Raw */) {
      const lines = [
        this._line(`// [Raw Code Block] ${node.name}`),
        ...(node.rawCode ?? "").split("\n").map((l) => this._line(l))
      ];
      return { code: lines.join("\n") };
    }
    if (node.status === "stub" /* Stub */) {
      return { code: this._line(`// TODO: ${node.name} (stub)`) };
    }
    switch (node.category) {
      case "function" /* Function */:
        return this._emitFunction(node, graph);
      case "variable" /* Variable */:
        return this._emitVariable(node, graph);
      case "operator" /* Operator */:
        return this._emitOperator(node, graph);
      case "control" /* Control */:
        return this._emitControl(node, graph);
      case "io" /* IO */:
        return this._emitIO(node, graph);
      case "literal" /* Literal */:
        return this._emitLiteral(node, graph);
      case "comment" /* Comment */:
        return this._emitComment(node);
      case "container" /* Container */:
        return this._emitContainer(node, graph);
      case "entry" /* Entry */:
        return this._emitEntry(node, graph);
      case "custom" /* Custom */:
        return this._emitCustom(node, graph);
      case "include" /* Include */:
        return { code: null };
      // handled by emitPreamble
      default:
        return { code: null, error: `Unknown node category: ${node.category}` };
    }
  }
  // ── Category Handlers ──────────────────────────────────────────────
  _emitFunction(node, graph) {
    const returnPin = node.outputs.find((p) => p.pinType.kind === "data");
    const returnType = returnPin?.pinType.kind === "data" ? cppTypeString(returnPin.pinType.dataType) : "void";
    const params = node.inputs.filter((p) => p.pinType.kind === "data").map((p) => {
      const dt = p.pinType.kind === "data" ? cppTypeString(p.pinType.dataType) : "auto";
      return `${dt} ${p.name}`;
    }).join(", ");
    const bodyLines = node.metadata["body"];
    const body = bodyLines ? bodyLines.map((l) => this._line("    " + l)).join("\n") : this._line("    // function body");
    const lines = [
      "",
      this._line(`${returnType} ${node.name}(${params}) {`),
      body,
      this._line("}")
    ];
    return { code: lines.join("\n") };
  }
  _emitVariable(node, graph) {
    const outPin = node.outputs.find((p) => p.pinType.kind === "data");
    if (!outPin || outPin.pinType.kind !== "data") {
      return { code: null, error: "Variable node has no typed output pin" };
    }
    const type = cppTypeString(outPin.pinType.dataType);
    const value = node.metadata["value"];
    const init = value !== void 0 ? ` = ${value}` : "";
    return { code: this._line(`${type} ${node.name}${init};`) };
  }
  _emitOperator(node, graph) {
    const op = node.metadata["operator"] ?? "+";
    const resultVar = node.metadata["resultVar"] ?? `_op_${node.id}`;
    const inputNames = this._getInputNames(node, graph);
    if (inputNames.length < 2) {
      return {
        code: this._line(`// operator ${op}: needs 2 inputs`),
        error: "Operator requires at least 2 inputs"
      };
    }
    const outPin = node.outputs.find((p) => p.pinType.kind === "data");
    const type = outPin?.pinType.kind === "data" ? cppTypeString(outPin.pinType.dataType) : "auto";
    return {
      code: this._line(`${type} ${resultVar} = ${inputNames[0]} ${op} ${inputNames[1]};`)
    };
  }
  _emitControl(node, graph) {
    const controlType = node.metadata["controlType"] ?? "if";
    switch (controlType) {
      case "if": {
        const condition = node.metadata["condition"] ?? "true";
        const bodyLines = node.metadata["body"] ?? [];
        const elseLines = node.metadata["elseBody"] ?? [];
        const lines = [
          this._line(`if (${condition}) {`),
          ...bodyLines.map((l) => this._line("    " + l)),
          this._line("}")
        ];
        if (elseLines.length > 0) {
          lines.pop();
          lines.push(this._line("} else {"));
          lines.push(...elseLines.map((l) => this._line("    " + l)));
          lines.push(this._line("}"));
        }
        return { code: lines.join("\n") };
      }
      case "for": {
        const init = node.metadata["init"] ?? "int i = 0";
        const condition = node.metadata["condition"] ?? "i < 10";
        const increment = node.metadata["increment"] ?? "i++";
        const bodyLines = node.metadata["body"] ?? [];
        const lines = [
          this._line(`for (${init}; ${condition}; ${increment}) {`),
          ...bodyLines.map((l) => this._line("    " + l)),
          this._line("}")
        ];
        return { code: lines.join("\n") };
      }
      case "while": {
        const condition = node.metadata["condition"] ?? "true";
        const bodyLines = node.metadata["body"] ?? [];
        const lines = [
          this._line(`while (${condition}) {`),
          ...bodyLines.map((l) => this._line("    " + l)),
          this._line("}")
        ];
        return { code: lines.join("\n") };
      }
      case "switch": {
        const expr = node.metadata["expression"] ?? "value";
        const cases = node.metadata["cases"] ?? [];
        const lines = [this._line(`switch (${expr}) {`)];
        for (const c of cases) {
          lines.push(this._line(`    case ${c.value}:`));
          for (const bl of c.body) lines.push(this._line("        " + bl));
          lines.push(this._line("        break;"));
        }
        const defaultBody = node.metadata["defaultBody"] ?? [];
        if (defaultBody.length > 0) {
          lines.push(this._line("    default:"));
          for (const dl of defaultBody) lines.push(this._line("        " + dl));
          lines.push(this._line("        break;"));
        }
        lines.push(this._line("}"));
        return { code: lines.join("\n") };
      }
      default:
        return { code: null, error: `Unknown control type: ${controlType}` };
    }
  }
  _emitIO(node, graph) {
    const ioType = node.metadata["ioType"] ?? "cout";
    switch (ioType) {
      case "cout": {
        const value = node.metadata["value"] ?? this._getInputNames(node, graph)[0] ?? '""';
        const endl = node.metadata["endl"] !== false;
        return {
          code: this._line(`std::cout << ${value}${endl ? " << std::endl" : ""};`)
        };
      }
      case "cin": {
        const varName = node.metadata["variable"] ?? "_input";
        return { code: this._line(`std::cin >> ${varName};`) };
      }
      default:
        return { code: null, error: `Unknown IO type: ${ioType}` };
    }
  }
  _emitLiteral(node, _graph) {
    const varName = node.metadata["varName"];
    if (!varName) return { code: null };
    const outPin = node.outputs.find((p) => p.pinType.kind === "data");
    const type = outPin?.pinType.kind === "data" ? cppTypeString(outPin.pinType.dataType) : "auto";
    const value = node.metadata["value"] ?? "0";
    return { code: this._line(`const ${type} ${varName} = ${value};`) };
  }
  _emitComment(node) {
    const text = node.metadata["text"] ?? node.name;
    const lines = text.split("\n");
    if (lines.length === 1) {
      return { code: this._line(`// ${lines[0]}`) };
    }
    return {
      code: [
        this._line("/*"),
        ...lines.map((l) => this._line(` * ${l}`)),
        this._line(" */")
      ].join("\n")
    };
  }
  _emitContainer(node, graph) {
    const containerType = node.metadata["containerType"] ?? "class";
    const accessModifier = node.metadata["access"] ?? "public";
    const bodyLines = node.metadata["body"] ?? [];
    switch (containerType) {
      case "class": {
        const baseClass = node.metadata["baseClass"];
        const inheritance = baseClass ? ` : public ${baseClass}` : "";
        const lines = [
          "",
          this._line(`class ${node.name}${inheritance} {`),
          this._line(`${accessModifier}:`),
          ...bodyLines.map((l) => this._line("    " + l)),
          this._line("};")
        ];
        return { code: lines.join("\n") };
      }
      case "struct": {
        const lines = [
          "",
          this._line(`struct ${node.name} {`),
          ...bodyLines.map((l) => this._line("    " + l)),
          this._line("};")
        ];
        return { code: lines.join("\n") };
      }
      case "namespace": {
        const lines = [
          "",
          this._line(`namespace ${node.name} {`),
          ...bodyLines.map((l) => this._line("    " + l)),
          this._line(`} // namespace ${node.name}`)
        ];
        return { code: lines.join("\n") };
      }
      default:
        return { code: null, error: `Unknown container type: ${containerType}` };
    }
  }
  _emitEntry(node, graph) {
    const argc = node.metadata["useArgs"] ?? false;
    const bodyLines = node.metadata["body"] ?? ["return 0;"];
    const params = argc ? "int argc, char* argv[]" : "";
    const lines = [
      "",
      this._line(`int main(${params}) {`),
      ...bodyLines.map((l) => this._line("    " + l)),
      this._line("}")
    ];
    return { code: lines.join("\n") };
  }
  _emitCustom(node, _graph) {
    if (node.rawCode) {
      return { code: node.rawCode };
    }
    return { code: this._line(`// Custom node: ${node.name}`) };
  }
  // ── Helpers ─────────────────────────────────────────────────────────
  /** Get the names of variables connected to this node's input pins */
  _getInputNames(node, graph) {
    const names = [];
    for (const pin of node.inputs) {
      if (pin.pinType.kind !== "data") continue;
      const edge = [...graph.edges.values()].find(
        (e) => e.targetNodeId === node.id && e.targetPinId === pin.id
      );
      if (edge) {
        const sourceNode = graph.nodes.get(edge.sourceNodeId);
        if (sourceNode) {
          const varName = sourceNode.metadata["varName"] ?? sourceNode.metadata["resultVar"] ?? sourceNode.name;
          names.push(varName);
        }
      } else if (pin.defaultValue) {
        names.push(pin.defaultValue);
      }
    }
    return names;
  }
};

// src/extension.ts
registerLanguage(new CppEmitter());
var panels = /* @__PURE__ */ new Map();
var editorColumns = /* @__PURE__ */ new Map();
var writingFromWebview = false;
function activate(context) {
  const openCmd = vscode.commands.registerCommand(
    "visualScripting.openVisualView",
    () => openVisualView(context)
  );
  const closeCmd = vscode.commands.registerCommand(
    "visualScripting.openDefaultView",
    () => openDefaultView()
  );
  const onSave = vscode.workspace.onDidSaveTextDocument((doc) => {
    if (writingFromWebview) return;
    const panel = panels.get(doc.uri.fsPath);
    if (!panel) return;
    const graph = parseFile(doc.getText(), filenameBase(doc.uri.fsPath));
    panel.webview.postMessage({ type: "loadGraph", data: graph });
  });
  context.subscriptions.push(openCmd, closeCmd, onSave);
}
function deactivate() {
}
function openDefaultView() {
  for (const [filePath, panel] of panels) {
    if (panel.active) {
      const col = editorColumns.get(filePath) ?? vscode.ViewColumn.Active;
      panel.dispose();
      vscode.window.showTextDocument(vscode.Uri.file(filePath), { viewColumn: col });
      return;
    }
  }
}
async function openVisualView(context) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showErrorMessage("Open a C++ file first.");
    return;
  }
  const doc = editor.document;
  const filePath = doc.uri.fsPath;
  if (!/\.(cpp|c|h|hpp)$/i.test(filePath)) {
    vscode.window.showErrorMessage("Visual Coding works with .cpp / .c / .h / .hpp files.");
    return;
  }
  const existing = panels.get(filePath);
  if (existing) {
    existing.reveal();
    return;
  }
  const column = editor.viewColumn ?? vscode.ViewColumn.Active;
  editorColumns.set(filePath, column);
  const title = path.basename(filePath);
  const panel = vscode.window.createWebviewPanel(
    "visualCodingView",
    title,
    { viewColumn: column, preserveFocus: false },
    {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "media")],
      retainContextWhenHidden: true
    }
  );
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const iconLight = vscode.Uri.joinPath(context.extensionUri, "media", "icon.png");
  const iconDark = vscode.Uri.joinPath(context.extensionUri, "media", "icon.png");
  panel.iconPath = { light: iconLight, dark: iconDark };
  panels.set(filePath, panel);
  panel.onDidDispose(() => {
    panels.delete(filePath);
    editorColumns.delete(filePath);
  });
  const graph = parseFile(doc.getText(), filenameBase(filePath));
  panel.webview.html = buildHtml(panel.webview, context.extensionUri, graph);
  panel.webview.onDidReceiveMessage(
    async (msg) => {
      if (msg.type === "syncSource" && msg.code) {
        writingFromWebview = true;
        try {
          const uri = vscode.Uri.file(filePath);
          const edit = new vscode.WorkspaceEdit();
          const currentDoc = await vscode.workspace.openTextDocument(uri);
          const fullRange = new vscode.Range(
            currentDoc.positionAt(0),
            currentDoc.positionAt(currentDoc.getText().length)
          );
          edit.replace(uri, fullRange, msg.code);
          await vscode.workspace.applyEdit(edit);
          await currentDoc.save();
        } catch {
        } finally {
          writingFromWebview = false;
        }
      } else if (msg.type === "openDefaultView") {
        const col = editorColumns.get(filePath) ?? vscode.ViewColumn.Active;
        panel.dispose();
        vscode.window.showTextDocument(vscode.Uri.file(filePath), { viewColumn: col });
      }
    },
    void 0,
    []
  );
}
function parseFile(sourceCode, name) {
  try {
    const result = parseCpp(sourceCode);
    result.graph.markDeadCode();
    result.graph.metadata.name = name;
    return graphToViewerJson(result.graph, sourceCode);
  } catch (err) {
    return {
      name,
      language: "cpp",
      sourceCode,
      nodes: [],
      edges: [],
      parseError: err.message
    };
  }
}
function buildHtml(webview, extensionUri, graphData) {
  const mediaDir = path.join(extensionUri.fsPath, "media", "assets");
  let jsFile = "";
  let cssFile = "";
  try {
    const files = fs.readdirSync(mediaDir);
    jsFile = files.find((f) => f.endsWith(".js")) ?? "";
    cssFile = files.find((f) => f.endsWith(".css")) ?? "";
  } catch {
    return errorPage("Media assets not found. Please reinstall the extension.");
  }
  if (!jsFile) {
    return errorPage("Viewer JS asset not found in extension media folder.");
  }
  const mediaUri = vscode.Uri.joinPath(extensionUri, "media");
  const jsUri = webview.asWebviewUri(
    vscode.Uri.joinPath(mediaUri, "assets", jsFile)
  );
  const cssUri = cssFile ? webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, "assets", cssFile)) : null;
  const graphJson = JSON.stringify(graphData);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none';
             style-src ${webview.cspSource} 'unsafe-inline';
             script-src 'unsafe-eval' 'unsafe-inline' ${webview.cspSource};
             font-src ${webview.cspSource} data:;
             img-src ${webview.cspSource} data: blob:;
             worker-src blob:;">
  <title>Visual Scripting</title>
  ${cssUri ? `<link rel="stylesheet" href="${cssUri}">` : ""}
  <style>
    html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script>window.GRAPH_DATA = ${graphJson}; window.IS_VSCODE = true;</script>
  <script type="module" src="${jsUri}"></script>
</body>
</html>`;
}
function errorPage(message) {
  return `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:20px;color:#c00">
    <h2>Visual Scripting \u2014 Error</h2><p>${message}</p>
  </body></html>`;
}
function filenameBase(filePath) {
  return path.basename(filePath, path.extname(filePath));
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate
});
//# sourceMappingURL=extension.js.map
