// ============================================================================
// test-viewer — parse C++ code and output viewer JSON
// Run: npx tsx src/test-viewer.ts [path-to-cpp-file]
//   If no file given, uses built-in demo code.
// ============================================================================

import { readFileSync, copyFileSync } from "node:fs";
import { resolve, basename } from "node:path";
import { registerLanguage } from "./core/index.js";
import { CppEmitter } from "../languages/cpp/emitter.js";
import { parseCpp } from "../languages/cpp/parser.js";
import { exportViewerJson } from "./viewer-export.js";

registerLanguage(new CppEmitter());

const filePath = process.argv[2];
let sourceCode: string;
let outputName: string;

if (filePath) {
  const absPath = resolve(filePath);
  sourceCode = readFileSync(absPath, "utf-8");
  outputName = basename(absPath, ".cpp");
  console.log(`Reading: ${absPath}`);
} else {
  outputName = "test-viewer";
  sourceCode = `
#include <iostream>
#include <string>
#include <vector>

// Calculates the factorial recursively
int factorial(int n) {
    if (n <= 1) {
        return 1;
    }
    return n * factorial(n - 1);
}

// Checks if a number is prime
bool isPrime(int num) {
    if (num < 2) return false;
    for (int i = 2; i * i <= num; i++) {
        if (num % i == 0) return false;
    }
    return true;
}

// Greets a user by name
void greet(std::string name) {
    std::cout << "Hello, " << name << "!" << std::endl;
}

// Unused utility - dead code
double square(double x) {
    return x * x;
}

struct Point {
    double x;
    double y;
    double distance();
};

class Shape {
    int sides;
    std::string name;
    double area();
};

int main() {
    greet("World");
    int n = 10;
    int fact = factorial(n);
    std::cout << "Factorial of " << n << " is " << fact << std::endl;

    for (int i = 2; i <= 20; i++) {
        if (isPrime(i)) {
            std::cout << i << " is prime" << std::endl;
        }
    }

    std::vector<int> primes;
    for (int i = 2; i <= 50; i++) {
        if (isPrime(i)) {
            primes.push_back(i);
        }
    }

    std::cout << "Found " << primes.size() << " primes" << std::endl;
    return 0;
}
`;
}

const parseResult = parseCpp(sourceCode);
parseResult.graph.markDeadCode();

console.log(`Parsed: ${parseResult.graph.nodes.size} nodes, ${parseResult.errors.length} errors`);
for (const node of parseResult.graph.nodes.values()) {
  const dead = node.isDeadCode ? " [DEAD]" : "";
  const calls = node.calls?.length ? ` calls=[${node.calls.join(", ")}]` : "";
  console.log(`  [${node.category}] ${node.name}${dead}${calls}`);
}

exportViewerJson(parseResult.graph, `${outputName}.json`, sourceCode);

// Also copy to viewer/public for direct loading
try {
  copyFileSync(`${outputName}.json`, `viewer/public/demo-viewer.json`);
  console.log(`\nWrote ${outputName}.json and copied to viewer/public/demo-viewer.json`);
} catch {
  console.log(`\nWrote ${outputName}.json — copy to viewer/public/demo-viewer.json to load automatically.`);
}
