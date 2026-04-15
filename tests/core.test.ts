// ============================================================================
// UNIT TESTS — Core graph model, type system, serialization
// ============================================================================

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  Graph,
  NodeBuilder,
  NodeCategory,
  NodeStatus,
  PrimitiveType,
  PassMode,
  dataPin,
  execPin,
  makeDataType,
  typesCompatible,
  typeToString,
  resetIdCounter,
  serializeGraph,
  deserializeGraph,
} from "../src/core/index.js";

// ── Type System Tests ─────────────────────────────────────────────────

describe("Type System", () => {
  it("creates data types correctly", () => {
    const intType = makeDataType(PrimitiveType.Int);
    assert.equal(intType.primitive, PrimitiveType.Int);
    assert.equal(intType.passMode, PassMode.Value);
    assert.equal(intType.isConst, false);
  });

  it("creates const reference types", () => {
    const t = makeDataType(PrimitiveType.String, {
      isConst: true,
      passMode: PassMode.Reference,
    });
    assert.equal(t.isConst, true);
    assert.equal(t.passMode, PassMode.Reference);
  });

  it("allows compatible type connections (widening)", () => {
    const intType = makeDataType(PrimitiveType.Int);
    const floatType = makeDataType(PrimitiveType.Float);
    const doubleType = makeDataType(PrimitiveType.Double);

    // int → float (widening) should work
    assert.equal(typesCompatible(intType, floatType), true);
    // int → double should work
    assert.equal(typesCompatible(intType, doubleType), true);
    // float → double should work
    assert.equal(typesCompatible(floatType, doubleType), true);
  });

  it("rejects incompatible type connections (narrowing)", () => {
    const intType = makeDataType(PrimitiveType.Int);
    const doubleType = makeDataType(PrimitiveType.Double);
    const stringType = makeDataType(PrimitiveType.String);

    // double → int (narrowing) should fail
    assert.equal(typesCompatible(doubleType, intType), false);
    // string → int should fail
    assert.equal(typesCompatible(stringType, intType), false);
  });

  it("formats type strings correctly", () => {
    assert.equal(typeToString(makeDataType(PrimitiveType.Int)), "int");
    assert.equal(
      typeToString(makeDataType(PrimitiveType.String, { isConst: true, passMode: PassMode.Reference })),
      "const string&"
    );
    assert.equal(
      typeToString(makeDataType(PrimitiveType.Int, { passMode: PassMode.Pointer })),
      "int*"
    );
  });
});

// ── Graph Model Tests ─────────────────────────────────────────────────

describe("Graph Model", () => {
  it("creates a graph with metadata", () => {
    const g = new Graph("TestGraph", "cpp");
    assert.equal(g.metadata.name, "TestGraph");
    assert.equal(g.metadata.language, "cpp");
  });

  it("adds and retrieves nodes", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");
    const node = new NodeBuilder("myFunc", NodeCategory.Function)
      .input("a", dataPin(PrimitiveType.Int))
      .output("result", dataPin(PrimitiveType.Int))
      .build();

    g.addNode(node);
    assert.equal(g.nodes.size, 1);
    assert.equal(g.getNode(node.id)?.name, "myFunc");
  });

  it("removes nodes and their connected edges", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");
    const n1 = new NodeBuilder("A", NodeCategory.Variable)
      .output("out", dataPin(PrimitiveType.Int))
      .build();
    const n2 = new NodeBuilder("B", NodeCategory.Variable)
      .input("in", dataPin(PrimitiveType.Int))
      .build();

    g.addNode(n1);
    g.addNode(n2);
    const edge = g.connect(n1.id, n1.outputs[0].id, n2.id, n2.inputs[0].id);
    assert.ok(typeof edge !== "string"); // should succeed
    assert.equal(g.edges.size, 1);

    g.removeNode(n1.id);
    assert.equal(g.nodes.size, 1);
    assert.equal(g.edges.size, 0); // edge should be gone too
  });

  it("connects compatible pins", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");
    const n1 = new NodeBuilder("A", NodeCategory.Variable)
      .output("value", dataPin(PrimitiveType.Int))
      .build();
    const n2 = new NodeBuilder("B", NodeCategory.Operator)
      .input("left", dataPin(PrimitiveType.Int))
      .build();

    g.addNode(n1);
    g.addNode(n2);
    const result = g.connect(n1.id, n1.outputs[0].id, n2.id, n2.inputs[0].id);
    assert.ok(typeof result !== "string", `Expected edge, got error: ${result}`);
  });

  it("rejects incompatible type connections", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");
    const n1 = new NodeBuilder("A", NodeCategory.Variable)
      .output("value", dataPin(PrimitiveType.String))
      .build();
    const n2 = new NodeBuilder("B", NodeCategory.Operator)
      .input("left", dataPin(PrimitiveType.Int))
      .build();

    g.addNode(n1);
    g.addNode(n2);
    const result = g.connect(n1.id, n1.outputs[0].id, n2.id, n2.inputs[0].id);
    assert.ok(typeof result === "string"); // should be error message
    assert.ok(result.includes("Type mismatch"));
  });

  it("prevents self-connections", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");
    const n = new NodeBuilder("A", NodeCategory.Function)
      .output("out", dataPin(PrimitiveType.Int))
      .input("in", dataPin(PrimitiveType.Int))
      .build();

    g.addNode(n);
    const result = g.connect(n.id, n.outputs[0].id, n.id, n.inputs[0].id);
    assert.ok(typeof result === "string");
    assert.ok(result.includes("itself"));
  });

  it("prevents duplicate connections", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");
    const n1 = new NodeBuilder("A", NodeCategory.Variable)
      .output("out", dataPin(PrimitiveType.Int))
      .build();
    const n2 = new NodeBuilder("B", NodeCategory.Variable)
      .input("in", dataPin(PrimitiveType.Int))
      .build();

    g.addNode(n1);
    g.addNode(n2);
    g.connect(n1.id, n1.outputs[0].id, n2.id, n2.inputs[0].id);
    const dup = g.connect(n1.id, n1.outputs[0].id, n2.id, n2.inputs[0].id);
    assert.ok(typeof dup === "string");
    assert.ok(dup.includes("already exists"));
  });

  it("connects exec pins", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");
    const n1 = new NodeBuilder("Start", NodeCategory.Entry)
      .execOut("then")
      .build();
    const n2 = new NodeBuilder("PrintHello", NodeCategory.IO)
      .execIn("exec")
      .execOut("then")
      .build();

    g.addNode(n1);
    g.addNode(n2);
    const result = g.connect(n1.id, n1.outputs[0].id, n2.id, n2.inputs[0].id);
    assert.ok(typeof result !== "string");
  });
});

// ── Topological Sort Tests ────────────────────────────────────────────

describe("Topological Sort", () => {
  it("sorts a simple chain correctly", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");
    const n1 = new NodeBuilder("A", NodeCategory.Variable)
      .output("out", dataPin(PrimitiveType.Int))
      .build();
    const n2 = new NodeBuilder("B", NodeCategory.Operator)
      .input("in", dataPin(PrimitiveType.Int))
      .output("out", dataPin(PrimitiveType.Int))
      .build();
    const n3 = new NodeBuilder("C", NodeCategory.IO)
      .input("in", dataPin(PrimitiveType.Int))
      .build();

    g.addNode(n1);
    g.addNode(n2);
    g.addNode(n3);
    g.connect(n1.id, n1.outputs[0].id, n2.id, n2.inputs[0].id);
    g.connect(n2.id, n2.outputs[0].id, n3.id, n3.inputs[0].id);

    const sorted = g.topologicalSort();
    assert.ok(sorted !== null);
    assert.equal(sorted.length, 3);
    // A must come before B, B before C
    const names = sorted.map(n => n.name);
    assert.ok(names.indexOf("A") < names.indexOf("B"));
    assert.ok(names.indexOf("B") < names.indexOf("C"));
  });

  it("detects cycles", () => {
    resetIdCounter(1);
    const g = new Graph("Test", "cpp");
    const n1 = new NodeBuilder("A", NodeCategory.Function)
      .input("in", dataPin(PrimitiveType.Int))
      .output("out", dataPin(PrimitiveType.Int))
      .build();
    const n2 = new NodeBuilder("B", NodeCategory.Function)
      .input("in", dataPin(PrimitiveType.Int))
      .output("out", dataPin(PrimitiveType.Int))
      .build();

    g.addNode(n1);
    g.addNode(n2);
    g.connect(n1.id, n1.outputs[0].id, n2.id, n2.inputs[0].id);
    g.connect(n2.id, n2.outputs[0].id, n1.id, n1.inputs[0].id);

    const sorted = g.topologicalSort();
    assert.equal(sorted, null);
    assert.equal(g.hasCycles(), true);
  });
});

// ── Serialization Tests ───────────────────────────────────────────────

describe("Serialization", () => {
  it("round-trips a graph through JSON", () => {
    resetIdCounter();
    const g = new Graph("Serialization Test", "cpp");
    const n1 = new NodeBuilder("myVar", NodeCategory.Variable)
      .position(100, 200)
      .output("value", dataPin(PrimitiveType.Int))
      .meta("value", "42")
      .build();
    const n2 = new NodeBuilder("print", NodeCategory.IO)
      .position(300, 200)
      .input("data", dataPin(PrimitiveType.Int))
      .meta("ioType", "cout")
      .build();

    g.addNode(n1);
    g.addNode(n2);
    g.connect(n1.id, n1.outputs[0].id, n2.id, n2.inputs[0].id);

    // Serialize
    const json = serializeGraph(g);
    assert.ok(json.includes("vscript"));
    assert.ok(json.includes("myVar"));

    // Deserialize
    const result = deserializeGraph(json);
    assert.ok(result instanceof Graph);
    assert.equal(result.nodes.size, 2);
    assert.equal(result.edges.size, 1);
    assert.equal(result.metadata.name, "Serialization Test");
  });

  it("reports error on invalid JSON", () => {
    const result = deserializeGraph("not json");
    assert.ok(!(result instanceof Graph));
    assert.equal((result as { error: string }).error, "Invalid JSON");
  });

  it("reports error on wrong format", () => {
    const result = deserializeGraph(JSON.stringify({ format: "wrong" }));
    assert.ok(!(result instanceof Graph));
  });
});

// ── Error/Poison Node Tests ───────────────────────────────────────────

describe("Error Nodes (Poison Pattern)", () => {
  it("marks graph as invalid when error nodes present", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");

    const goodNode = new NodeBuilder("goodFunc", NodeCategory.Function)
      .output("out", dataPin(PrimitiveType.Int))
      .build();

    const errorNode = new NodeBuilder("badChunk", NodeCategory.Custom)
      .error("Could not parse template metaprogramming", { start: 42, end: 58 })
      .rawCode("template<typename... Args> auto fold(Args&&... args) { ... }")
      .build();

    g.addNode(goodNode);
    g.addNode(errorNode);

    assert.equal(g.isValid(), false);
    assert.equal(g.getErrorNodes().length, 1);
    assert.equal(g.getErrorNodes()[0].errorMessage, "Could not parse template metaprogramming");
  });

  it("marks graph as valid with only normal nodes", () => {
    resetIdCounter();
    const g = new Graph("Test", "cpp");
    const node = new NodeBuilder("ok", NodeCategory.Variable)
      .output("out", dataPin(PrimitiveType.Int))
      .build();
    g.addNode(node);
    assert.equal(g.isValid(), true);
  });
});

console.log("\n🧪 Running Visual Scripting Core Tests...\n");
