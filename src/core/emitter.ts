// ============================================================================
// EMITTER — base interface that every language implements
// ============================================================================

import { Graph, Node, Edge } from "./graph.js";

/** Result of code generation */
export interface EmitResult {
  success: boolean;
  code: string;           // generated source code
  errors: EmitError[];    // any errors encountered
  warnings: string[];
}

export interface EmitError {
  nodeId: number;
  message: string;
  severity: "error" | "warning";
}

/**
 * Base class for language-specific code emitters.
 * To add a new language, extend this class and implement emitNode().
 */
export abstract class LanguageEmitter {
  /** Language identifier — "cpp", "python", "rust", etc. */
  abstract readonly languageId: string;

  /** File extension for generated code */
  abstract readonly fileExtension: string;

  /** Human-readable language name */
  abstract readonly displayName: string;

  /**
   * Generate complete source code from a graph.
   */
  emit(graph: Graph): EmitResult {
    const errors: EmitError[] = [];
    const warnings: string[] = [];

    // Check for error nodes first
    const errorNodes = graph.getErrorNodes();
    if (errorNodes.length > 0) {
      for (const node of errorNodes) {
        errors.push({
          nodeId: node.id,
          message: node.errorMessage ?? "Unknown error",
          severity: "error",
        });
      }
      return {
        success: false,
        code: "",
        errors,
        warnings: ["Graph contains error nodes. Fix them before generating code."],
      };
    }

    // Topological sort
    const sorted = graph.topologicalSort();
    if (!sorted) {
      return {
        success: false,
        code: "",
        errors: [{ nodeId: -1, message: "Graph contains cycles", severity: "error" }],
        warnings: [],
      };
    }

    // Emit code
    const lines: string[] = [];

    // Let language emit its preamble (includes, imports, etc.)
    const preamble = this.emitPreamble(graph);
    if (preamble) lines.push(preamble);

    // Emit each node in order
    for (const node of sorted) {
      const nodeCode = this.emitNode(node, graph);
      if (nodeCode.error) {
        errors.push({
          nodeId: node.id,
          message: nodeCode.error,
          severity: "error",
        });
      }
      if (nodeCode.code) {
        lines.push(nodeCode.code);
      }
    }

    // Let language emit its postamble
    const postamble = this.emitPostamble(graph);
    if (postamble) lines.push(postamble);

    return {
      success: errors.length === 0,
      code: lines.join("\n"),
      errors,
      warnings,
    };
  }

  /** Emit file header — includes, imports, using statements */
  protected emitPreamble(_graph: Graph): string | null {
    return null;
  }

  /** Emit file footer — closing brackets, etc. */
  protected emitPostamble(_graph: Graph): string | null {
    return null;
  }

  /** Emit code for a single node. This is what each language implements. */
  protected abstract emitNode(
    node: Node,
    graph: Graph,
  ): { code: string | null; error?: string };
}
