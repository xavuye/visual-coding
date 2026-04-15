// ============================================================================
// UNIT TESTS — C++ Emitter & Parser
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
  resetIdCounter,
} from "../src/core/index.js";
import { CppEmitter, cppTypeString } from "../languages/cpp/emitter.js";
import { parseCpp } from "../languages/cpp/parser.js";

const emitter = new CppEmitter();

// ── C++ Type String Tests ─────────────────────────────────────────────

describe("C++ Type Strings", () => {
  it("maps primitive types", () => {
    assert.equal(cppTypeString(makeDataType(PrimitiveType.Int)), "int");
    assert.equal(cppTypeString(makeDataType(PrimitiveType.Bool)), "bool");
    assert.equal(cppTypeString(makeDataType(PrimitiveType.String)), "std::string");
    assert.equal(cppTypeString(makeDataType(PrimitiveType.Double)), "double");
    assert.equal(cppTypeString(makeDataType(PrimitiveType.Void)), "void");
  });

  it("handles const reference", () => {
    const t = makeDataType(PrimitiveType.String, {
      isConst: true,
      passMode: PassMode.Reference,
    });
    assert.equal(cppTypeString(t), "const std::string&");
  });

  it("handles pointer", () => {
    const t = makeDataType(PrimitiveType.Int, { passMode: PassMode.Pointer });
    assert.equal(cppTypeString(t), "int*");
  });

  it("handles vector (dynamic array)", () => {
    const t = makeDataType(PrimitiveType.Int, { isArray: true });
    assert.equal(cppTypeString(t), "std::vector<int>");
  });

  it("handles fixed-size array", () => {
    const t = makeDataType(PrimitiveType.Float, { isArray: true, arraySize: 3 });
    assert.equal(cppTypeString(t), "std::array<float, 3>");
  });
});

// ── Code Emission Tests ───────────────────────────────────────────────

describe("C++ Code Emission", () => {
  it("emits a hello world program", () => {
    resetIdCounter();
    const g = new Graph("HelloWorld", "cpp");

    const entry = new NodeBuilder("main", NodeCategory.Entry)
      .position(0, 0)
      .meta("body", ['std::cout << "Hello, World!" << std::endl;', "return 0;"])
      .build();

    g.addNode(entry);
    const result = emitter.emit(g);

    assert.equal(result.success, true);
    assert.ok(result.code.includes("#include <iostream>"));
    assert.ok(result.code.includes("int main()"));
    assert.ok(result.code.includes("Hello, World!"));
    assert.ok(result.code.includes("return 0;"));
  });

  it("emits a function with parameters", () => {
    resetIdCounter();
    const g = new Graph("FuncTest", "cpp");

    const func = new NodeBuilder("add", NodeCategory.Function)
      .position(0, 0)
      .input("a", dataPin(PrimitiveType.Int))
      .input("b", dataPin(PrimitiveType.Int))
      .output("result", dataPin(PrimitiveType.Int))
      .meta("body", ["return a + b;"])
      .build();

    g.addNode(func);
    const result = emitter.emit(g);

    assert.equal(result.success, true);
    assert.ok(result.code.includes("int add(int a, int b)"));
    assert.ok(result.code.includes("return a + b;"));
  });

  it("emits variable declarations", () => {
    resetIdCounter();
    const g = new Graph("VarTest", "cpp");

    const v = new NodeBuilder("count", NodeCategory.Variable)
      .output("value", dataPin(PrimitiveType.Int))
      .meta("value", "42")
      .meta("varName", "count")
      .build();

    g.addNode(v);
    const result = emitter.emit(g);

    assert.equal(result.success, true);
    assert.ok(result.code.includes("int count = 42;"));
  });

  it("emits if/else control flow", () => {
    resetIdCounter();
    const g = new Graph("IfTest", "cpp");

    const ifNode = new NodeBuilder("if", NodeCategory.Control)
      .meta("controlType", "if")
      .meta("condition", "x > 0")
      .meta("body", ['std::cout << "positive" << std::endl;'])
      .meta("elseBody", ['std::cout << "non-positive" << std::endl;'])
      .build();

    g.addNode(ifNode);
    const result = emitter.emit(g);

    assert.equal(result.success, true);
    assert.ok(result.code.includes("if (x > 0)"));
    assert.ok(result.code.includes("} else {"));
    assert.ok(result.code.includes("positive"));
  });

  it("emits for loop", () => {
    resetIdCounter();
    const g = new Graph("ForTest", "cpp");

    const forNode = new NodeBuilder("for", NodeCategory.Control)
      .meta("controlType", "for")
      .meta("init", "int i = 0")
      .meta("condition", "i < 10")
      .meta("increment", "i++")
      .meta("body", ['std::cout << i << std::endl;'])
      .build();

    g.addNode(forNode);
    const result = emitter.emit(g);

    assert.equal(result.success, true);
    assert.ok(result.code.includes("for (int i = 0; i < 10; i++)"));
  });

  it("emits class definition", () => {
    resetIdCounter();
    const g = new Graph("ClassTest", "cpp");

    const cls = new NodeBuilder("Player", NodeCategory.Container)
      .meta("containerType", "class")
      .meta("baseClass", "Entity")
      .meta("body", ["int health;", "void takeDamage(int dmg);"])
      .build();

    g.addNode(cls);
    const result = emitter.emit(g);

    assert.equal(result.success, true);
    assert.ok(result.code.includes("class Player : public Entity"));
    assert.ok(result.code.includes("int health;"));
  });

  it("refuses to emit when error nodes present", () => {
    resetIdCounter();
    const g = new Graph("ErrorTest", "cpp");

    const errorNode = new NodeBuilder("broken", NodeCategory.Custom)
      .error("Parse failure")
      .build();

    g.addNode(errorNode);
    const result = emitter.emit(g);

    assert.equal(result.success, false);
    assert.ok(result.errors.length > 0);
  });

  it("emits cout correctly", () => {
    resetIdCounter();
    const g = new Graph("IOTest", "cpp");

    const io = new NodeBuilder("print", NodeCategory.IO)
      .meta("ioType", "cout")
      .meta("value", '"Hello"')
      .build();

    g.addNode(io);
    const result = emitter.emit(g);

    assert.equal(result.success, true);
    assert.ok(result.code.includes('std::cout << "Hello" << std::endl;'));
  });
});

// ── C++ Parser Tests ──────────────────────────────────────────────────

describe("C++ Parser (Code → Graph)", () => {
  it("parses a simple function", () => {
    const code = `
int add(int a, int b) {
    return a + b;
}
`;
    const result = parseCpp(code);
    assert.equal(result.errors.length, 0);
    assert.ok(result.graph.nodes.size >= 1);

    const funcNode = [...result.graph.nodes.values()].find(n => n.name === "add");
    assert.ok(funcNode);
    assert.equal(funcNode.category, NodeCategory.Function);
    assert.equal(funcNode.inputs.length, 3); // exec + 2 params
    assert.ok(funcNode.outputs.length >= 1);
  });

  it("parses main() as Entry node", () => {
    const code = `
int main() {
    return 0;
}
`;
    const result = parseCpp(code);
    assert.equal(result.errors.length, 0);
    const mainNode = [...result.graph.nodes.values()].find(n => n.name === "main");
    assert.ok(mainNode);
    assert.equal(mainNode.category, NodeCategory.Entry);
  });

  it("parses variable declarations", () => {
    const code = `int x = 42;`;
    const result = parseCpp(code);
    assert.equal(result.errors.length, 0);
    const varNode = [...result.graph.nodes.values()].find(n => n.name === "x");
    assert.ok(varNode);
    assert.equal(varNode.category, NodeCategory.Variable);
    assert.equal(varNode.metadata["value"], "42");
  });

  it("parses class definition", () => {
    const code = `
class Player : public Entity {
    int health;
    void update();
};
`;
    const result = parseCpp(code);
    assert.equal(result.errors.length, 0);
    const cls = [...result.graph.nodes.values()].find(n => n.name === "Player");
    assert.ok(cls);
    assert.equal(cls.category, NodeCategory.Container);
    assert.equal(cls.metadata["containerType"], "class");
    assert.equal(cls.metadata["baseClass"], "Entity");
  });

  it("parses for loop", () => {
    const code = `
for (int i = 0; i < 10; i++) {
    x++;
}
`;
    const result = parseCpp(code);
    assert.equal(result.errors.length, 0);
    const forNode = [...result.graph.nodes.values()].find(n => n.name === "for");
    assert.ok(forNode);
    assert.equal(forNode.category, NodeCategory.Control);
    assert.equal(forNode.metadata["controlType"], "for");
  });

  it("creates error node for unparseable code", () => {
    const code = `
template<typename... Args>
auto fold(Args&&... args) {
    return (args + ...);
}
`;
    const result = parseCpp(code);
    // The template line should fail to parse and become an error/raw node
    assert.ok(result.graph.nodes.size > 0);
    // At least one node should have error status or be raw
    const hasErrorOrRaw = [...result.graph.nodes.values()].some(
      n => n.status === NodeStatus.Error || n.status === NodeStatus.Raw
    );
    assert.ok(hasErrorOrRaw || result.errors.length > 0,
      "Should produce error/raw node for template metaprogramming");
  });

  it("round-trips: C++ → Graph → C++ preserves structure", () => {
    resetIdCounter();
    const code = `
#include <iostream>

int add(int a, int b) {
    return a + b;
}

int main() {
    int result = add(3, 4);
    std::cout << result << std::endl;
    return 0;
}
`;
    // Parse to graph
    const parseResult = parseCpp(code);
    assert.equal(parseResult.errors.length, 0);

    // Emit back to C++
    const emitResult = emitter.emit(parseResult.graph);
    assert.equal(emitResult.success, true);

    // Verify key elements are preserved
    assert.ok(emitResult.code.includes("int add(int a, int b)"));
    assert.ok(emitResult.code.includes("int main("));
    assert.ok(emitResult.code.includes("#include <iostream>"));
  });
});

console.log("\n🧪 Running C++ Language Tests...\n");
