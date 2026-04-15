// ============================================================================
// C++ PARSER — converts C++ source code into a node graph
// ============================================================================
// This is a lightweight regex-based parser for common C++ patterns.
// It handles: functions, variables, classes, structs, control flow,
// and wraps anything it can't parse as Error/Raw nodes.
// ============================================================================

import {
  Graph,
  Node,
  NodeBuilder,
  NodeCategory,
  NodeStatus,
  PrimitiveType,
  PassMode,
  dataPin,
  execPin,
  makeDataType,
  type DataType,
} from "../../src/core/index.js";

// ── Call extraction helper ─────────────────────────────────────────────

/** Extract function call names from body lines (simple identifier-followed-by-paren pattern) */
function extractCalls(bodyLines: string[]): string[] {
  const calls = new Set<string>();
  const callRe = /\b([a-zA-Z_]\w*)\s*\(/g;
  const skip = new Set([
    "if", "while", "for", "switch", "catch", "sizeof", "alignof",
    "return", "new", "delete", "throw",
  ]);
  for (const line of bodyLines) {
    let m: RegExpExecArray | null;
    callRe.lastIndex = 0;
    while ((m = callRe.exec(line)) !== null) {
      const name = m[1];
      if (!skip.has(name)) calls.add(name);
    }
  }
  return [...calls];
}

/** Parse result — either a graph or critical error */
export interface ParseResult {
  graph: Graph;
  errors: ParseError[];
  warnings: string[];
}

export interface ParseError {
  line: number;
  endLine: number;
  message: string;
  rawCode: string;
}

// ── Type Mapping ──────────────────────────────────────────────────────

const TYPE_MAP: Record<string, PrimitiveType> = {
  void: PrimitiveType.Void,
  bool: PrimitiveType.Bool,
  int: PrimitiveType.Int,
  float: PrimitiveType.Float,
  double: PrimitiveType.Double,
  char: PrimitiveType.Char,
  string: PrimitiveType.String,
  "std::string": PrimitiveType.String,
};

function parseCppType(typeStr: string): DataType {
  const trimmed = typeStr.trim();
  let isConst = false;
  let passMode = PassMode.Value;
  let cleaned = trimmed;

  // Extract const
  if (cleaned.startsWith("const ")) {
    isConst = true;
    cleaned = cleaned.slice(6).trim();
  }

  // Extract pass mode
  if (cleaned.endsWith("*")) {
    passMode = PassMode.Pointer;
    cleaned = cleaned.slice(0, -1).trim();
  } else if (cleaned.endsWith("&")) {
    passMode = PassMode.Reference;
    cleaned = cleaned.slice(0, -1).trim();
  }

  const primitive = TYPE_MAP[cleaned] ?? PrimitiveType.Int;
  const isCustom = !(cleaned in TYPE_MAP);

  return {
    primitive,
    passMode,
    isConst,
    isArray: false,
    customTypeName: isCustom ? cleaned : undefined,
  };
}

// ── Main Parser ──────────────────────────────────────────────────────

export function parseCpp(sourceCode: string): ParseResult {
  const graph = new Graph("Parsed Graph", "cpp");
  const errors: ParseError[] = [];
  const warnings: string[] = [];
  const lines = sourceCode.split("\n");

  let i = 0;
  let posY = 0;
  let pendingComment: string | null = null;

  while (i < lines.length) {
    const line = lines[i].trim();

    // Empty lines: flush pending single-line comment (no longer "above" next code)
    if (line === "") {
      pendingComment = null;
      i++;
      continue;
    }

    // #include → Include node
    const includeMatch = line.match(/^#include\s*[<"]([^>"]+)[>"]/)
    if (includeMatch) {
      const includePath = includeMatch[1];
      const includeNode = new NodeBuilder(includePath, NodeCategory.Include)
        .position(0, posY)
        .includePath(includePath)
        .build();
      // Capture inline comment (e.g. #include <iostream> // comment)
      const afterInclude = line.replace(/^#include\s*[<"][^>"]+[>"]\s*/, '');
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

    // Other preprocessor directives — skip
    if (line.startsWith("#")) {
      i++;
      continue;
    }

    // "using" statement — skip
    if (line.startsWith("using ")) {
      i++;
      continue;
    }

    // Single-line comment — buffer for next node
    if (line.startsWith("//")) {
      const commentText = line.slice(2).trim();
      pendingComment = pendingComment ? pendingComment + "\n" + commentText : commentText;
      i++;
      continue;
    }

    // Block comments — buffer as pending
    if (line.startsWith("/*")) {
      const commentLines: string[] = [];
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

    // Try each pattern
    let matched = false;

    // 1. Function definition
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

    // 2. Class/struct definition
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

    // 3. Variable declaration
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

    // 4. Control flow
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

    // 5. Standalone expression (cout, cin, function call)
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

    // Could not parse — create ERROR node
    if (!matched) {
      const errorEnd = findBlockEnd(lines, i);
      const rawCode = lines.slice(i, errorEnd + 1).join("\n");
      const errorNode = new NodeBuilder("Parse Error", NodeCategory.Custom)
        .position(0, posY)
        .error(`Could not parse code at lines ${i + 1}-${errorEnd + 1}`, {
          start: i + 1,
          end: errorEnd + 1,
        })
        .rawCode(rawCode)
        .build();
      if (pendingComment) {
        errorNode.attachedComment = pendingComment;
        pendingComment = null;
      }
      graph.addNode(errorNode);
      errors.push({
        line: i + 1,
        endLine: errorEnd + 1,
        message: `Could not parse code`,
        rawCode,
      });
      i = errorEnd + 1;
      posY += 100;
    }
  }

  return { graph, errors, warnings };
}

// ── Pattern Matchers ──────────────────────────────────────────────────

interface FunctionMatch {
  returnType: string;
  name: string;
  params: Array<{ type: string; name: string }>;
  body: string[];
  startLine: number;
  endLine: number;
}

function tryParseFunction(lines: string[], startIdx: number): FunctionMatch | null {
  const line = lines[startIdx].trim();
  // Match: type name(params) {
  const match = line.match(
    /^([\w:<>&*\s]+?)\s+(\w+)\s*\(([^)]*)\)\s*(const)?\s*\{?\s*$/
  );
  if (!match) return null;

  const returnType = match[1].trim();
  const name = match[2];
  const paramStr = match[3].trim();

  // Don't match "if", "while", "for", "switch" etc.
  const reserved = ["if", "else", "while", "for", "switch", "return", "class", "struct", "namespace"];
  if (reserved.includes(name)) return null;

  // Parse parameters
  const params: Array<{ type: string; name: string }> = [];
  if (paramStr) {
    for (const p of paramStr.split(",")) {
      const pt = p.trim();
      const lastSpace = pt.lastIndexOf(" ");
      if (lastSpace > 0) {
        params.push({
          type: pt.slice(0, lastSpace).trim(),
          name: pt.slice(lastSpace + 1).trim(),
        });
      }
    }
  }

  // Find closing brace
  let braceOpen = line.includes("{");
  if (!braceOpen) {
    // Check next line for opening brace
    if (startIdx + 1 < lines.length && lines[startIdx + 1].trim() === "{") {
      braceOpen = true;
    } else {
      return null; // not a function definition, maybe a declaration
    }
  }

  const endLine = findMatchingBrace(lines, startIdx);
  if (endLine === -1) return null;

  // Extract body (lines between braces)
  const bodyStart = braceOpen ? startIdx + 1 : startIdx + 2;
  const body = lines.slice(bodyStart, endLine).map(l => l.trim()).filter(l => l !== "");

  return { returnType, name, params, body, startLine: startIdx, endLine };
}

interface ClassMatch {
  type: "class" | "struct" | "namespace";
  name: string;
  baseClass?: string;
  body: string[];
  startLine: number;
  endLine: number;
}

function tryParseClass(lines: string[], startIdx: number): ClassMatch | null {
  const line = lines[startIdx].trim();
  const match = line.match(/^(class|struct|namespace)\s+(\w+)\s*(?::\s*(?:public|private|protected)\s+(\w+))?\s*\{?\s*$/);
  if (!match) return null;

  const type = match[1] as "class" | "struct" | "namespace";
  const name = match[2];
  const baseClass = match[3];

  const endLine = findMatchingBrace(lines, startIdx);
  if (endLine === -1) return null;

  const bodyStart = startIdx + 1;
  const body = lines.slice(bodyStart, endLine).map(l => l.trim()).filter(l => l !== "");

  return { type, name, baseClass, body, startLine: startIdx, endLine };
}

interface VariableMatch {
  type: string;
  name: string;
  value?: string;
  isConst: boolean;
}

function tryParseVariable(line: string): VariableMatch | null {
  // Match: type name = value; or type name;
  const match = line.match(
    /^(const\s+)?([\w:<>&*]+)\s+(\w+)\s*(?:=\s*(.+?))?\s*;\s*$/
  );
  if (!match) return null;

  const isConst = !!match[1];
  const type = match[2];
  const name = match[3];
  const value = match[4]?.trim();

  // Don't match return statements or function calls
  const reserved = ["return", "break", "continue", "delete", "new", "throw"];
  if (reserved.includes(type)) return null;

  return { type, name, value, isConst };
}

interface ControlMatch {
  controlType: "if" | "for" | "while" | "switch";
  condition: string;
  init?: string;
  increment?: string;
  body: string[];
  elseBody?: string[];
  startLine: number;
  endLine: number;
}

function tryParseControl(lines: string[], startIdx: number): ControlMatch | null {
  const line = lines[startIdx].trim();

  // if statement
  let match = line.match(/^if\s*\((.+)\)\s*\{?\s*$/);
  if (match) {
    const endLine = findMatchingBrace(lines, startIdx);
    if (endLine === -1) return null;
    const body = lines.slice(startIdx + 1, endLine).map(l => l.trim()).filter(l => l !== "");

    // Check for else
    let elseBody: string[] | undefined;
    if (endLine + 1 < lines.length) {
      const elseLine = lines[endLine + 1]?.trim();
      if (elseLine && (elseLine.startsWith("} else") || elseLine === "else {" || elseLine === "else{")) {
        const elseEnd = findMatchingBrace(lines, endLine + 1);
        if (elseEnd !== -1) {
          elseBody = lines.slice(endLine + 2, elseEnd).map(l => l.trim()).filter(l => l !== "");
          return {
            controlType: "if", condition: match[1], body, elseBody,
            startLine: startIdx, endLine: elseEnd,
          };
        }
      }
    }

    return { controlType: "if", condition: match[1], body, startLine: startIdx, endLine };
  }

  // for loop
  match = line.match(/^for\s*\((.+?);(.+?);(.+?)\)\s*\{?\s*$/);
  if (match) {
    const endLine = findMatchingBrace(lines, startIdx);
    if (endLine === -1) return null;
    const body = lines.slice(startIdx + 1, endLine).map(l => l.trim()).filter(l => l !== "");
    return {
      controlType: "for", condition: match[2].trim(),
      init: match[1].trim(), increment: match[3].trim(),
      body, startLine: startIdx, endLine,
    };
  }

  // while loop
  match = line.match(/^while\s*\((.+)\)\s*\{?\s*$/);
  if (match) {
    const endLine = findMatchingBrace(lines, startIdx);
    if (endLine === -1) return null;
    const body = lines.slice(startIdx + 1, endLine).map(l => l.trim()).filter(l => l !== "");
    return { controlType: "while", condition: match[1], body, startLine: startIdx, endLine };
  }

  // switch
  match = line.match(/^switch\s*\((.+)\)\s*\{?\s*$/);
  if (match) {
    const endLine = findMatchingBrace(lines, startIdx);
    if (endLine === -1) return null;
    const body = lines.slice(startIdx + 1, endLine).map(l => l.trim()).filter(l => l !== "");
    return { controlType: "switch", condition: match[1], body, startLine: startIdx, endLine };
  }

  return null;
}

interface ExpressionMatch {
  type: "cout" | "cin" | "return" | "call";
  value: string;
}

function tryParseExpression(line: string): ExpressionMatch | null {
  // std::cout << ...
  let match = line.match(/^std::cout\s*<<\s*(.+?)\s*;$/);
  if (match) return { type: "cout", value: match[1].replace(/\s*<<\s*std::endl$/, "") };

  // std::cin >> ...
  match = line.match(/^std::cin\s*>>\s*(\w+)\s*;$/);
  if (match) return { type: "cin", value: match[1] };

  // return statement
  match = line.match(/^return\s*(.*?)\s*;$/);
  if (match) return { type: "return", value: match[1] };

  // Function call — name(args);
  match = line.match(/^(\w+)\s*\(([^)]*)\)\s*;$/);
  if (match) return { type: "call", value: line };

  return null;
}

// ── Node Builders ─────────────────────────────────────────────────────

function buildFunctionNode(m: FunctionMatch, posY: number): Node {
  const builder = new NodeBuilder(m.name, NodeCategory.Function)
    .position(0, posY)
    .execIn()
    .execOut();

  // Add parameter input pins
  for (const p of m.params) {
    const dt = parseCppType(p.type);
    builder.input(p.name, { kind: "data", dataType: dt });
  }

  // Add return output pin
  const returnDt = parseCppType(m.returnType);
  if (returnDt.primitive !== PrimitiveType.Void) {
    builder.output("return", { kind: "data", dataType: returnDt });
  }

  // Store body lines
  builder.meta("body", m.body);

  // Extract function calls from body
  const calledFunctions = extractCalls(m.body);
  if (calledFunctions.length > 0) {
    builder.calls(calledFunctions);
  }

  // Is it main()?
  if (m.name === "main") {
    const node = builder.build();
    node.category = NodeCategory.Entry;
    if (m.params.length > 0) {
      node.metadata["useArgs"] = true;
    }
    return node;
  }

  return builder.build();
}

function buildClassNode(m: ClassMatch, posY: number): Node {
  const builder = new NodeBuilder(m.name, NodeCategory.Container)
    .position(0, posY)
    .meta("containerType", m.type)
    .meta("body", m.body);

  if (m.baseClass) {
    builder.meta("baseClass", m.baseClass);
  }

  return builder.build();
}

function buildVariableNode(m: VariableMatch, posY: number, lineNum: number): Node {
  const dt = parseCppType((m.isConst ? "const " : "") + m.type);
  const builder = new NodeBuilder(m.name, NodeCategory.Variable)
    .position(0, posY)
    .output("value", { kind: "data", dataType: dt })
    .meta("varName", m.name);

  if (m.value !== undefined) {
    builder.meta("value", m.value);
  }

  return builder.build();
}

function buildControlNode(m: ControlMatch, posY: number): Node {
  const builder = new NodeBuilder(m.controlType, NodeCategory.Control)
    .position(0, posY)
    .execIn()
    .execOut()
    .meta("controlType", m.controlType)
    .meta("condition", m.condition)
    .meta("body", m.body);

  if (m.init) builder.meta("init", m.init);
  if (m.increment) builder.meta("increment", m.increment);
  if (m.elseBody) builder.meta("elseBody", m.elseBody);

  return builder.build();
}

function buildExpressionNode(m: ExpressionMatch, posY: number, lineNum: number): Node {
  switch (m.type) {
    case "cout":
      return new NodeBuilder("Console Output", NodeCategory.IO)
        .position(0, posY)
        .execIn()
        .execOut()
        .meta("ioType", "cout")
        .meta("value", m.value)
        .build();
    case "cin":
      return new NodeBuilder("Console Input", NodeCategory.IO)
        .position(0, posY)
        .execIn()
        .execOut()
        .meta("ioType", "cin")
        .meta("variable", m.value)
        .build();
    case "return":
      return new NodeBuilder("Return", NodeCategory.Function)
        .position(0, posY)
        .execIn()
        .meta("body", [`return ${m.value};`])
        .build();
    case "call":
      return new NodeBuilder("Function Call", NodeCategory.Custom)
        .position(0, posY)
        .execIn()
        .execOut()
        .rawCode(m.value)
        .build();
  }
}

// ── Utility ──────────────────────────────────────────────────────────

/** Find the line number of the matching closing brace */
function findMatchingBrace(lines: string[], startIdx: number): number {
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

/** Find where the current "block" ends (for unparseable code) */
function findBlockEnd(lines: string[], startIdx: number): number {
  const line = lines[startIdx];
  // If it contains a brace, find the matching one
  if (line.includes("{")) {
    const end = findMatchingBrace(lines, startIdx);
    return end !== -1 ? end : startIdx;
  }
  // Otherwise just this line
  return startIdx;
}
