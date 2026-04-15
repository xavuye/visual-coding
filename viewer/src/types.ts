// ============================================================================
// Types matching viewer-export.ts output
// ============================================================================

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
  returnComment?: string;
  isDeadCode: boolean;
  isEntry: boolean;
  errorMessage?: string;
  errorLines?: { start: number; end: number };
  bodyLines?: string[];
  returnExpr?: string;
  calls?: string[];
  includePath?: string;
  position: { x: number; y: number };
  order?: number;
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
  order?: number;
}

export interface ViewerGraph {
  name: string;
  language: string;
  sourceCode?: string;
  nodes: ViewerNode[];
  edges: ViewerEdge[];
  combinedInclude?: ViewerCombinedInclude;
}
