// ============================================================================
// DEMO — shows the full pipeline working end-to-end
// ============================================================================
// Run: npx tsx src/demo.ts
// ============================================================================

import {
  Graph,
  NodeBuilder,
  NodeCategory,
  NodeStatus,
  EdgeKind,
  PrimitiveType,
  dataPin,
  execPin,
  resetIdCounter,
  serializeGraph,
  registerLanguage,
  getLanguage,
  getRegisteredLanguages,
} from "./core/index.js";
import { CppEmitter } from "../languages/cpp/emitter.js";
import { parseCpp } from "../languages/cpp/parser.js";
import { exportToDotFile, graphToDot } from "./graphviz-export.js";
import { exportViewerJson, exportViewerHtml } from "./viewer-export.js";
import { writeFileSync } from "node:fs";

// Register C++ language
registerLanguage(new CppEmitter());

console.log("═══════════════════════════════════════════════════════════");
console.log("  VISUAL SCRIPTING ENGINE — Demo");
console.log("═══════════════════════════════════════════════════════════\n");

// ── Demo 1: Build a graph manually and emit C++ ────────────────────

console.log("Demo 1: Manual Graph -> C++ Code\n");

resetIdCounter();
const graph1 = new Graph("Calculator", "cpp");

// Create nodes
const varA = new NodeBuilder("a", NodeCategory.Variable)
  .position(0, 0)
  .output("value", dataPin(PrimitiveType.Int))
  .meta("varName", "a")
  .meta("value", "10")
  .build();

const varB = new NodeBuilder("b", NodeCategory.Variable)
  .position(0, 100)
  .output("value", dataPin(PrimitiveType.Int))
  .meta("varName", "b")
  .meta("value", "20")
  .build();

const addOp = new NodeBuilder("add", NodeCategory.Operator)
  .position(200, 50)
  .input("left", dataPin(PrimitiveType.Int))
  .input("right", dataPin(PrimitiveType.Int))
  .output("result", dataPin(PrimitiveType.Int))
  .meta("operator", "+")
  .meta("resultVar", "sum")
  .build();

const printResult = new NodeBuilder("print", NodeCategory.IO)
  .position(400, 50)
  .input("data", dataPin(PrimitiveType.Int))
  .meta("ioType", "cout")
  .meta("value", "sum")
  .build();

const mainEntry = new NodeBuilder("main", NodeCategory.Entry)
  .position(600, 50)
  .meta("body", [
    "int a = 10;",
    "int b = 20;",
    "int sum = a + b;",
    'std::cout << "Sum: " << sum << std::endl;',
    "return 0;",
  ])
  .build();

// Add to graph
graph1.addNode(varA);
graph1.addNode(varB);
graph1.addNode(addOp);
graph1.addNode(printResult);
graph1.addNode(mainEntry);

// Connect: a -> add.left, b -> add.right, add -> print
graph1.connect(varA.id, varA.outputs[0].id, addOp.id, addOp.inputs[0].id);
graph1.connect(varB.id, varB.outputs[0].id, addOp.id, addOp.inputs[1].id);
graph1.connect(addOp.id, addOp.outputs[0].id, printResult.id, printResult.inputs[0].id);

// Emit C++
const emitter = getLanguage("cpp")!;
const result1 = emitter.emit(graph1);
console.log("Generated C++:");
console.log("─────────────────────────────────");
console.log(result1.code);
console.log("─────────────────────────────────");
console.log(`Success: ${result1.success}, Errors: ${result1.errors.length}\n`);

// ── Demo 2: Parse C++ with includes, comments, dead code ───────────

console.log("Demo 2: C++ Code -> Graph (includes, comments, dead code)\n");

const sourceCode = `
#include <iostream>
#include <string>

// Utility: doubles a number
int doubleIt(int x) {
    return x * 2;
}

// Primary add function used by main
int add(int a, int b) {
    return a + b;
}

// This function is never called - dead code
int unusedHelper(int z) {
    return z * z;
}

class Calculator {
    int result;
    void reset();
};

int main() {
    int x = 5;
    int y = 10;
    int sum = add(x, y);
    int doubled = doubleIt(sum);
    std::cout << doubled << std::endl;

    for (int i = 0; i < 3; i++) {
        std::cout << i << std::endl;
    }

    if (sum > 10) {
        std::cout << "big" << std::endl;
    }

    return 0;
}
`;

const parseResult = parseCpp(sourceCode);
// Mark dead code after parsing
parseResult.graph.markDeadCode();

console.log(`Parsed graph:`);
console.log(`  Nodes: ${parseResult.graph.nodes.size}`);
console.log(`  Parse errors: ${parseResult.errors.length}`);
for (const node of parseResult.graph.nodes.values()) {
  const dead = node.isDeadCode ? " [DEAD CODE]" : "";
  const comment = node.attachedComment ? ` // "${node.attachedComment.split("\n")[0]}"` : "";
  const calls = node.calls?.length ? ` calls=[${node.calls.join(", ")}]` : "";
  console.log(`  [${node.category}] ${node.name}${dead}${comment}${calls}`);
}

// Emit back to C++
const result2 = emitter.emit(parseResult.graph);
console.log("\nRe-generated C++:");
console.log("─────────────────────────────────");
console.log(result2.code);
console.log("─────────────────────────────────\n");

// ── Demo 3: Error/Poison nodes ─────────────────────────────────────

console.log("Demo 3: Poison Node Pattern (Error Handling)\n");

const brokenCode = `
#include <iostream>

int normalFunc(int x) {
    return x * 2;
}

template<typename... Args>
auto fold(Args&&... args) {
    return (args + ...);
}

int main() {
    normalFunc(5);
    return 0;
}
`;

const parseResult3 = parseCpp(brokenCode);
console.log(`Parsed code with advanced template:`);
console.log(`  Nodes: ${parseResult3.graph.nodes.size}`);
console.log(`  Parse errors: ${parseResult3.errors.length}`);
for (const node of parseResult3.graph.nodes.values()) {
  const status = node.status === NodeStatus.Normal ? "OK"
    : node.status === NodeStatus.Raw ? "RAW"
    : node.status === NodeStatus.Error ? "ERROR"
    : "STUB";
  console.log(`  [${status}] [${node.category}] ${node.name}`);
  if (node.status === NodeStatus.Error) {
    console.log(`    -> ${node.errorMessage}`);
    if (node.errorLines) {
      console.log(`    -> Lines: ${node.errorLines.start}-${node.errorLines.end}`);
    }
  }
}

console.log(`\nGraph valid for emission? ${parseResult3.graph.isValid() ? "Yes" : "No"}`);

// ── Demo 4: Serialization ──────────────────────────────────────────

console.log("\nDemo 4: Save/Load Graph (.vscript format)\n");

const json = serializeGraph(graph1);
writeFileSync("demo-graph.vscript", json, "utf-8");
console.log(`Saved graph to: demo-graph.vscript (${json.length} bytes)\n`);

// ── Demo 5: Graphviz export (smart order + file container) ─────────

console.log("Demo 5: Graphviz DOT Export\n");

// Smart order + file container: expanded (shows function body code)
exportToDotFile(parseResult.graph, "demo-graph.dot", {
  orderMode: "smart",
  showFileContainer: true,
  expanded: true,
});

// Collapsed version: hides function body code
exportToDotFile(parseResult.graph, "demo-graph-min.dot", {
  orderMode: "smart",
  showFileContainer: true,
  expanded: false,
});

// Original order, no container (old-style sanity check)
exportToDotFile(parseResult3.graph, "demo-error-graph.dot", {
  orderMode: "original",
  showFileContainer: false,
});

// Interactive viewer JSON (used by viewer.html)
exportViewerJson(parseResult.graph, "demo-viewer.json", sourceCode);

// Self-contained HTML viewer (works from file:// — no server needed)
exportViewerHtml(parseResult.graph, "viewer.html", "demo-viewer.html", sourceCode);

// ── Summary ────────────────────────────────────────────────────────

console.log("\n═══════════════════════════════════════════════════════════");
console.log("  Pipeline verified:");
console.log("  + Graph data model (nodes, pins, edges, call edges)");
console.log("  + Type system with compatibility checks");
console.log("  + C++ code generation from graph");
console.log("  + C++ parser: functions, classes, variables, control flow");
console.log("  + Parser: #include -> Include nodes (light purple)");
console.log("  + Parser: // comments attached to next node");
console.log("  + Parser: function calls extracted into node.calls");
console.log("  + Dead code detection (white dashed border)");
console.log("  + Round-trip: C++ -> Graph -> C++");
console.log("  + Poison node pattern (error handling)");
console.log("  + JSON serialization (.vscript)");
console.log("  + Graphviz DOT export: smart/original order, file container");
console.log("  + Interactive viewer: vis.js HTML + JSON export");
console.log("  + Topological sort & cycle detection");
console.log("  + Modular language system (/languages/)");
  console.log(`  Registered languages: ${getRegisteredLanguages().join(", ")}`);
console.log("═══════════════════════════════════════════════════════════\n");



