// ============================================================================
// App — React Flow viewer with editing, undo/redo, source sync, categories
// ============================================================================

// ── VS Code WebView interop ───────────────────────────────────────────
declare global {
  interface Window {
    GRAPH_DATA?: ViewerGraph;
    IS_VSCODE?: boolean;
    acquireVsCodeApi?: () => {
      postMessage: (msg: unknown) => void;
      getState: () => unknown;
      setState: (s: unknown) => void;
    };
  }
}
// Acquire once at module load — calling it twice throws in VS Code WebView
const vscodeApi = typeof window !== 'undefined' && typeof window.acquireVsCodeApi === 'function'
  ? window.acquireVsCodeApi()
  : null;

import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  type Node as RFNode,
  type Edge as RFEdge,
  type NodeTypes,
  MarkerType,
  Panel,
  useReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import type { ViewerGraph, ViewerNode, ViewerPin } from './types';
import FunctionNode from './nodes/FunctionNode';
import IncludeNode from './nodes/IncludeNode';
import { computeLayout } from './layout';
import { reconstructSource, recomputeGraph, displayCategory } from './reconstruct';
import CategoryDropdown, { checkDataLoss, applyCategoryChange } from './CategoryDropdown';
import './styles.css';

// ── Node types ────────────────────────────────────────────────────────

const nodeTypes: NodeTypes = {
  functionNode: FunctionNode,
  includeNode: IncludeNode,
};

// ── Callbacks interface ───────────────────────────────────────────────

interface Callbacks {
  onToggleExpand: (id: string) => void;
  onToggleFullView: (id: string) => void;
  onUpdateNode: (id: string, patch: Partial<ViewerNode>) => void;
  onContextMenu: (e: React.MouseEvent, id: string) => void;
  onLibContextMenu: (e: React.MouseEvent, id: string, idx: number) => void;
  onCategoryClick: (e: React.MouseEvent, id: string) => void;
  onReorder: (id: string) => void;
  onReorderInclude: () => void;
  onUpdateLibrary: (idx: number, val: string) => void;
  onAddLibrary: () => void;
  onRemoveLibrary: (idx: number) => void;
  onUpdateLibComment: (idx: number, comment: string | null) => void;
}

interface UiTheme {
  functionColor: string;
  functionFill: string;
  entryColor: string;
  entryFill: string;
  containerColor: string;
  containerFill: string;
  namespaceColor: string;
  namespaceFill: string;
  controlColor: string;
  controlFill: string;
  includeColor: string;
  includeFill: string;
  fileHeaderColor: string;
  fileHeaderFill: string;
  deadColor: string;
  deadFill: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  actionColor: string;
  actionHover: string;
}

interface UiConfig {
  theme: UiTheme;
}

const UI_CONFIG_STORAGE_KEY = 'vs-ui-config-v1';

const DEFAULT_UI_THEME: UiTheme = {
  functionColor: '#4A90D9',
  functionFill: '#EAF4FB',
  entryColor: '#4A90D9',
  entryFill: '#EAF4FB',
  containerColor: '#7F8C8D',
  containerFill: '#F0F0F0',
  namespaceColor: '#27AE60',
  namespaceFill: '#EAFAF1',
  controlColor: '#F39C12',
  controlFill: '#FEF5E7',
  includeColor: '#9B59B6',
  includeFill: '#F5EEF8',
  fileHeaderColor: '#E67E22',
  fileHeaderFill: '#FDF2E9',
  deadColor: '#95A5A6',
  deadFill: '#F2F3F4',
  textPrimary: '#1F2937',
  textSecondary: '#2F3E4E',
  textMuted: '#4B5563',
  actionColor: '#314A74',
  actionHover: '#1D4ED8',
};

function makeDefaultUiConfig(): UiConfig {
  return { theme: { ...DEFAULT_UI_THEME } };
}

const UI_THEME_KEYS = Object.keys(DEFAULT_UI_THEME) as (keyof UiTheme)[];

function cloneUiConfig(config: UiConfig): UiConfig {
  return { theme: { ...config.theme } };
}

function uiConfigEquals(a: UiConfig, b: UiConfig): boolean {
  return UI_THEME_KEYS.every(key => a.theme[key] === b.theme[key]);
}

function normalizeHexColor(value: string): string | null {
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed.toUpperCase()}`;
  return null;
}

function pickThemeColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  return normalizeHexColor(value) ?? fallback;
}

function loadUiConfig(): UiConfig {
  if (typeof window === 'undefined') return makeDefaultUiConfig();
  try {
    const raw = window.localStorage.getItem(UI_CONFIG_STORAGE_KEY);
    if (!raw) return makeDefaultUiConfig();
    const parsed = JSON.parse(raw) as Partial<UiConfig>;
    const loadedTheme = parsed.theme ?? {};
    return {
      theme: {
        functionColor: pickThemeColor(loadedTheme.functionColor, DEFAULT_UI_THEME.functionColor),
        functionFill: pickThemeColor(loadedTheme.functionFill, DEFAULT_UI_THEME.functionFill),
        entryColor: pickThemeColor(loadedTheme.entryColor, DEFAULT_UI_THEME.entryColor),
        entryFill: pickThemeColor(loadedTheme.entryFill, DEFAULT_UI_THEME.entryFill),
        containerColor: pickThemeColor(loadedTheme.containerColor, DEFAULT_UI_THEME.containerColor),
        containerFill: pickThemeColor(loadedTheme.containerFill, DEFAULT_UI_THEME.containerFill),
        namespaceColor: pickThemeColor(loadedTheme.namespaceColor, DEFAULT_UI_THEME.namespaceColor),
        namespaceFill: pickThemeColor(loadedTheme.namespaceFill, DEFAULT_UI_THEME.namespaceFill),
        controlColor: pickThemeColor(loadedTheme.controlColor, DEFAULT_UI_THEME.controlColor),
        controlFill: pickThemeColor(loadedTheme.controlFill, DEFAULT_UI_THEME.controlFill),
        includeColor: pickThemeColor(loadedTheme.includeColor, DEFAULT_UI_THEME.includeColor),
        includeFill: pickThemeColor(loadedTheme.includeFill, DEFAULT_UI_THEME.includeFill),
        fileHeaderColor: pickThemeColor(loadedTheme.fileHeaderColor, DEFAULT_UI_THEME.fileHeaderColor),
        fileHeaderFill: pickThemeColor(loadedTheme.fileHeaderFill, DEFAULT_UI_THEME.fileHeaderFill),
        deadColor: pickThemeColor(loadedTheme.deadColor, DEFAULT_UI_THEME.deadColor),
        deadFill: pickThemeColor(loadedTheme.deadFill, DEFAULT_UI_THEME.deadFill),
        textPrimary: pickThemeColor(loadedTheme.textPrimary, DEFAULT_UI_THEME.textPrimary),
        textSecondary: pickThemeColor(loadedTheme.textSecondary, DEFAULT_UI_THEME.textSecondary),
        textMuted: pickThemeColor(loadedTheme.textMuted, DEFAULT_UI_THEME.textMuted),
        actionColor: pickThemeColor(loadedTheme.actionColor, DEFAULT_UI_THEME.actionColor),
        actionHover: pickThemeColor(loadedTheme.actionHover, DEFAULT_UI_THEME.actionHover),
      },
    };
  } catch {
    return makeDefaultUiConfig();
  }
}

// ── Build React Flow nodes + edges ────────────────────────────────────

// ── Smart paste: parse C++ snippet into node fields ───────────────────

function parseCodeSnippet(code: string): Partial<ViewerNode> & { detectedCategory?: string } {
  const lines = code.split('\n');
  const trimmed = code.trim();

  // Extract leading comment lines
  let comment = '';
  let codeStart = 0;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith('//')) {
      comment += (comment ? '\n' : '') + t.slice(2).trim();
      codeStart = i + 1;
    } else if (t === '' && codeStart === i) {
      codeStart = i + 1;
    } else {
      break;
    }
  }
  const codeBody = lines.slice(codeStart).join('\n').trim();

  // Try to match function: returnType funcName(params) {
  const funcMatch = codeBody.match(/^(\w[\w:*&<> ]*?)\s+(\w+)\s*\(([^)]*)\)\s*\{/);
  if (funcMatch) {
    const returnType = funcMatch[1].trim();
    const funcName = funcMatch[2];
    const paramStr = funcMatch[3].trim();

    // Extract body lines (between first { and last })
    const bodyStart = codeBody.indexOf('{');
    const bodyEnd = codeBody.lastIndexOf('}');
    const bodyContent = bodyStart >= 0 && bodyEnd > bodyStart
      ? codeBody.slice(bodyStart + 1, bodyEnd).split('\n').map(l => {
          // Remove one level of indentation (4 spaces or 1 tab)
          if (l.startsWith('    ')) return l.slice(4);
          if (l.startsWith('\t')) return l.slice(1);
          return l;
        }).filter((l, i, arr) => !(i === 0 && l.trim() === '') && !(i === arr.length - 1 && l.trim() === ''))
      : [];

    // Parse params
    const params: ViewerPin[] = [];
    const ts = Date.now();
    // Always add exec input/output
    const inputs: ViewerPin[] = [
      { id: ts, name: 'exec', direction: 'input', kind: 'exec', typeLabel: 'exec' },
    ];
    const outputs: ViewerPin[] = [
      { id: ts + 1, name: 'then', direction: 'output', kind: 'exec', typeLabel: 'exec' },
    ];

    if (paramStr) {
      const paramParts = paramStr.split(',');
      paramParts.forEach((p, i) => {
        const pt = p.trim();
        const lastSpace = pt.lastIndexOf(' ');
        if (lastSpace > 0) {
          const pType = pt.slice(0, lastSpace).trim();
          const pName = pt.slice(lastSpace + 1).trim();
          inputs.push({ id: ts + 10 + i, name: pName, direction: 'input', kind: 'data', typeLabel: pType });
        }
      });
    }

    if (returnType !== 'void') {
      outputs.push({ id: ts + 2, name: 'return', direction: 'output', kind: 'data', typeLabel: returnType });
    }

    // Check for return statement
    let returnExpr: string | undefined;
    const lastBodyLine = bodyContent.length > 0 ? bodyContent[bodyContent.length - 1].trim() : '';
    if (lastBodyLine.startsWith('return ') && lastBodyLine.endsWith(';')) {
      returnExpr = lastBodyLine.slice(7, -1).trim();
      bodyContent.pop(); // Remove the return line from bodyLines
    }

    return {
      label: funcName,
      category: funcName.toLowerCase() === 'main' ? 'FUNCTION' : 'FUNCTION',
      isEntry: funcName.toLowerCase() === 'main',
      inputs,
      outputs,
      bodyLines: bodyContent,
      returnExpr,
      comment: comment || undefined,
      detectedCategory: 'FUNCTION',
    };
  }

  // Try to match: class/struct/union/enum Name {
  const containerMatch = codeBody.match(/^(class|struct|union|enum)\s+(\w+)\s*\{/i);
  if (containerMatch) {
    const keyword = containerMatch[1].toLowerCase();
    const name = containerMatch[2];
    const bodyStart = codeBody.indexOf('{');
    const bodyEnd = codeBody.lastIndexOf('}');
    const bodyContent = bodyStart >= 0 && bodyEnd > bodyStart
      ? codeBody.slice(bodyStart + 1, bodyEnd).split('\n').map(l => {
          if (l.startsWith('    ')) return l.slice(4);
          if (l.startsWith('\t')) return l.slice(1);
          return l;
        }).filter((l, i, arr) => !(i === 0 && l.trim() === '') && !(i === arr.length - 1 && l.trim() === ''))
      : [];

    return {
      label: name,
      category: 'CONTAINER',
      inputs: [],
      outputs: [],
      bodyLines: bodyContent,
      comment: comment || undefined,
      metadata: { containerType: keyword },
      detectedCategory: keyword.toUpperCase(),
    };
  }

  // Try to match: namespace Name {
  const nsMatch = codeBody.match(/^namespace\s+(\w+)\s*\{/i);
  if (nsMatch) {
    const name = nsMatch[1];
    const bodyStart = codeBody.indexOf('{');
    const bodyEnd = codeBody.lastIndexOf('}');
    const bodyContent = bodyStart >= 0 && bodyEnd > bodyStart
      ? codeBody.slice(bodyStart + 1, bodyEnd).split('\n').map(l => {
          if (l.startsWith('    ')) return l.slice(4);
          if (l.startsWith('\t')) return l.slice(1);
          return l;
        }).filter((l, i, arr) => !(i === 0 && l.trim() === '') && !(i === arr.length - 1 && l.trim() === ''))
      : [];

    return {
      label: name,
      category: 'CONTAINER',
      inputs: [],
      outputs: [],
      bodyLines: bodyContent,
      comment: comment || undefined,
      metadata: { containerType: 'namespace' },
      detectedCategory: 'NAMESPACE',
    };
  }

  // No match — return as raw custom node
  return {
    label: '',
    category: 'FUNCTION',
    bodyLines: code.split('\n'),
    comment: comment || undefined,
  };
}

// ── Build React Flow nodes + edges ────────────────────────────────────

type ThemeNodeKind = 'function' | 'entry' | 'container' | 'namespace' | 'control' | 'fileHeader' | 'dead';

function nodeThemeKind(node: ViewerNode): ThemeNodeKind {
  if (node.isDeadCode) return 'dead';
  if (node.metadata?._fileHeader) return 'fileHeader';
  if (node.isEntry) return 'entry';

  const cat = node.category.toUpperCase();
  const containerType = String(node.metadata?.containerType ?? '').toUpperCase();
  const controlType = String(node.metadata?.controlType ?? '').toUpperCase();

  if (cat === 'NAMESPACE' || (cat === 'CONTAINER' && containerType === 'NAMESPACE')) return 'namespace';
  if (cat === 'CONTAINER' || ['CLASS', 'STRUCT', 'UNION', 'ENUM'].includes(cat)) return 'container';
  if (cat === 'CONTROL' || ['IF', 'ELSE', 'FOR', 'WHILE', 'SWITCH', 'TRY/CATCH'].includes(cat) || controlType.length > 0) return 'control';

  return 'function';
}

function nodePalette(node: ViewerNode, theme: UiTheme): { color: string; fill: string } {
  switch (nodeThemeKind(node)) {
    case 'dead':
      return { color: theme.deadColor, fill: theme.deadFill };
    case 'fileHeader':
      return { color: theme.fileHeaderColor, fill: theme.fileHeaderFill };
    case 'entry':
      return { color: theme.entryColor, fill: theme.entryFill };
    case 'container':
      return { color: theme.containerColor, fill: theme.containerFill };
    case 'namespace':
      return { color: theme.namespaceColor, fill: theme.namespaceFill };
    case 'control':
      return { color: theme.controlColor, fill: theme.controlFill };
    default:
      return { color: theme.functionColor, fill: theme.functionFill };
  }
}

function toReactFlowData(graph: ViewerGraph, expandedSet: Set<string>, fullViewSet: Set<string>, cb: Callbacks, gen: number, uiTheme: UiTheme, editCommentIdx?: number | null) {
  const layout = computeLayout(graph);
  const nodes: RFNode[] = [];
  const edges: RFEdge[] = [];

  // Build set of node labels for active-call filtering
  const nodeLabels = new Set(graph.nodes.map(n => n.label));

  // Include node
  if (graph.combinedInclude) {
    const pos = layout.positions.get(graph.combinedInclude.id) ?? { x: 80, y: 40 };
    nodes.push({
      id: graph.combinedInclude.id,
      type: 'includeNode',
      position: pos,
      data: {
        libraries: graph.combinedInclude.libraries,
        comments: graph.combinedInclude.comments,
        themeColor: uiTheme.includeColor,
        themeFill: uiTheme.includeFill,
        editCommentIdx: editCommentIdx,
        order: graph.combinedInclude.order,
        onUpdateLibrary: cb.onUpdateLibrary,
        onAddLibrary: cb.onAddLibrary,
        onRemoveLibrary: cb.onRemoveLibrary,
        onUpdateLibComment: cb.onUpdateLibComment,
        onContextMenu: cb.onContextMenu,
        onLibContextMenu: cb.onLibContextMenu,
        onReorderInclude: cb.onReorderInclude,
      },
    });
  }

  // Regular nodes
  for (const n of graph.nodes) {
    const pos = n.metadata?._userPlaced
      ? { x: n.position.x, y: n.position.y }
      : (layout.positions.get(n.id) ?? { x: n.position.x, y: n.position.y });
    const palette = nodePalette(n, uiTheme);
    // activeCalls: only calls that have a matching node AND are not self-referencing
    const activeCalls = (n.calls ?? []).filter(fn => nodeLabels.has(fn) && fn !== n.label);
    nodes.push({
      id: n.id,
      type: 'functionNode',
      position: pos,
      data: {
        ...n,
        color: palette.color,
        fill: palette.fill,
        _gen: gen,
        expanded: expandedSet.has(n.id),
        fullView: fullViewSet.has(n.id),
        activeCalls,
        onToggleExpand: cb.onToggleExpand,
        onToggleFullView: cb.onToggleFullView,
        onUpdateNode: cb.onUpdateNode,
        onContextMenu: cb.onContextMenu,
        onCategoryClick: cb.onCategoryClick,
        onReorder: cb.onReorder,
      },
    });
  }

  // Edges — smart routing (skip self-referencing)
  for (const e of graph.edges) {
    if (e.from === e.to) continue; // no self-referencing arrows
    const dash = e.style === 'dashed' ? '8 4' : e.style === 'dotted' ? '2 4' : undefined;

    let sourceHandle: string | undefined;
    let targetHandle: string | undefined;

    if (e.kind === 'call') {
      const sourceNode = graph.nodes.find(nd => nd.id === e.from);
      const targetNode = graph.nodes.find(nd => nd.id === e.to);
      const targetLabel = targetNode?.label ?? '';
      const isExpanded = expandedSet.has(e.from);

      if (isExpanded && sourceNode?.bodyLines) {
        const hasLine = sourceNode.bodyLines.some(l =>
          l.includes(targetLabel + '(') || l.includes(targetLabel + ' ('));
        sourceHandle = hasLine ? `callout-${targetLabel}` : 'callout-fallback';
      } else {
        sourceHandle = 'callout-fallback';
      }
      targetHandle = 'callin';
    } else {
      sourceHandle = e.fromPin != null ? `pin-${e.fromPin}` : undefined;
      targetHandle = e.toPin != null ? `pin-${e.toPin}` : undefined;
    }

    edges.push({
      id: e.id,
      source: e.from,
      target: e.to,
      sourceHandle,
      targetHandle,
      type: 'smoothstep',
      label: e.label || undefined,
      style: { stroke: e.color, strokeWidth: e.width, strokeDasharray: dash },
      labelStyle: { fontSize: 9, fontFamily: 'Consolas', fill: '#888' },
      labelBgStyle: { fill: '#2d2d2d', fillOpacity: 0.8 },
      labelBgPadding: [4, 2] as [number, number],
      markerEnd: {
        type: e.kind === 'call' ? MarkerType.Arrow : MarkerType.ArrowClosed,
        color: e.color,
        width: 16,
        height: 16,
      },
      animated: e.kind === 'exec',
      zIndex: 0,  // edges render below nodes
    });
  }

  return { nodes, edges };
}

// ── Code Panel ────────────────────────────────────────────────────────

function CodePanel({ source, highlightLines }: {
  source?: string;
  highlightLines?: { start: number; end: number };
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (highlightLines && ref.current) {
      const el = ref.current.querySelector(`[data-line="${highlightLines.start}"]`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [highlightLines]);

  if (!source) return <div className="code-panel-empty">No source code loaded.</div>;

  const lines = source.split('\n');
  return (
    <div className="code-lines" ref={ref}>
      {lines.map((line, i) => {
        const num = i + 1;
        const isHL = highlightLines && num >= highlightLines.start && num <= highlightLines.end;
        return (
          <div key={num} data-line={num} className={`code-line${isHL ? ' code-line-hl' : ''}`}>
            <span className="code-line-num">{num}</span>
            {line || ' '}
          </div>
        );
      })}
    </div>
  );
}

// ── Detail Panel ──────────────────────────────────────────────────────

function DetailPanel({ node }: { node: ViewerNode | null }) {
  if (!node) return null;
  return (
    <div className="detail-panel">
      <div className="detail-row"><span className="detail-label">Category</span><span>{node.category}</span></div>
      <div className="detail-row"><span className="detail-label">Name</span><span style={{ fontWeight: 600 }}>{node.label}</span></div>
      <div className="detail-row"><span className="detail-label">Status</span><span>{node.status}</span></div>
      {node.comment && <div className="detail-row"><span className="detail-label">Comment</span><span style={{ color: '#E67E22' }}>{node.comment}</span></div>}
      {node.isDeadCode && <div className="detail-row" style={{ color: '#BDC3C7' }}>Dead code</div>}
      {node.errorMessage && <div className="detail-row"><span className="detail-label">Error</span><span style={{ color: '#C0392B' }}>{node.errorMessage}</span></div>}
      {node.returnExpr && <div className="detail-row"><span className="detail-label">Returns</span><span>{node.returnExpr}</span></div>}
      {node.calls && node.calls.length > 0 && <div className="detail-row"><span className="detail-label">Calls</span><span>{node.calls.join(', ')}</span></div>}
    </div>
  );
}

// ── Context Menu ──────────────────────────────────────────────────────

interface CtxState { x: number; y: number; nodeId: string; libIndex?: number }

function ContextMenu({ state, graph, onClose, onAction, expandedSet }: {
  state: CtxState;
  graph: ViewerGraph;
  onClose: () => void;
  onAction: (action: string, nodeId: string) => void;
  expandedSet: Set<string>;
}) {
  // Check if it's the include node
  const isInclude = graph.combinedInclude?.id === state.nodeId;
  if (isInclude) {
    const hasAnyComment = graph.combinedInclude?.comments?.some(c => c != null);

    // Per-library right-click (has libIndex)
    if (state.libIndex != null) {
      const libComment = graph.combinedInclude?.comments?.[state.libIndex];
      return (
        <>
          <div className="ctx-backdrop" onClick={onClose} onContextMenu={e => { e.preventDefault(); onClose(); }} />
          <div className="ctx-menu" style={{ left: state.x, top: state.y }}>
            {libComment != null ? (
              <div className="ctx-item ctx-item-danger" onClick={() => { onAction('remove-lib-comment', state.nodeId); onClose(); }}>
                Remove Comment
              </div>
            ) : (
              <div className="ctx-item" onClick={() => { onAction('add-lib-comment', state.nodeId); onClose(); }}>
                Add Comment
              </div>
            )}
          </div>
        </>
      );
    }

    // Node-level right-click
    return (
      <>
        <div className="ctx-backdrop" onClick={onClose} onContextMenu={e => { e.preventDefault(); onClose(); }} />
        <div className="ctx-menu" style={{ left: state.x, top: state.y }}>
          {hasAnyComment && (
            <div className="ctx-item ctx-item-danger" onClick={() => { onAction('remove-all-lib-comments', state.nodeId); onClose(); }}>
              Remove All Comments
            </div>
          )}
          <div className="ctx-item ctx-item-danger" onClick={() => { onAction('delete-include', state.nodeId); onClose(); }}>
            Delete Include Block
          </div>
        </div>
      </>
    );
  }

  const node = graph.nodes.find(n => n.id === state.nodeId);
  if (!node) return null;

  const hasComment = node.comment != null;
  const hasReturnComment = node.returnComment != null;
  const hasReturn = node.outputs.some(p => p.kind === 'data');
  const hasBody = (node.bodyLines?.length ?? 0) > 0;
  const isExpanded = expandedSet.has(node.id);

  const items: { label: string; action: string; danger?: boolean; blue?: boolean }[] = [];

  // Entry point toggle (blue text)
  if (node.isEntry) {
    items.push({ label: 'Unmark as Entry', action: 'unmark-entry', blue: true });
  } else {
    items.push({ label: 'Mark as Entry', action: 'mark-entry', blue: true });
  }

  if (!hasComment) items.push({ label: 'Add Comment', action: 'add-comment' });
  else items.push({ label: 'Remove Comment', action: 'remove-comment' });
  if (hasReturn) {
    if (!hasReturnComment) items.push({ label: 'Add Return Comment', action: 'add-return-comment' });
    else items.push({ label: 'Remove Return Comment', action: 'remove-return-comment' });
  }
  if (hasBody) items.push({ label: isExpanded ? 'Collapse' : 'Expand', action: 'toggle-expand' });
  items.push({ label: 'Copy Node', action: 'copy-node' });
  items.push({ label: 'Undo', action: 'undo' });
  items.push({ label: 'Redo', action: 'redo' });
  items.push({ label: 'Delete Node', action: 'delete-node', danger: true });

  return (
    <>
      <div className="ctx-backdrop" onClick={onClose} onContextMenu={e => { e.preventDefault(); onClose(); }} />
      <div className="ctx-menu" style={{ left: state.x, top: state.y }}>
        {items.map((it, i) => (
          <div key={i}>
            {it.danger && <div className="ctx-separator" />}
            <div className={`ctx-item${it.danger ? ' ctx-item-danger' : ''}`}
              style={it.blue ? { color: '#2980B9', fontWeight: 600 } : undefined}
              onClick={() => { onAction(it.action, state.nodeId); onClose(); }}>
              {it.label}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
// ── Confirm Dialog (custom, VS Code-friendly) ─────────────────────────

function ConfirmDialog({ message, confirmLabel = 'Continue', cancelLabel = 'Cancel', onConfirm, onCancel, onClose }: {
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel?: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <div className="confirm-backdrop" onClick={onClose} />
      <div className="confirm-dialog">
        <div className="confirm-msg">{message}</div>
        <div className="confirm-actions">
          <button className="btn confirm-cancel" onClick={() => { onCancel?.(); onClose(); }}>{cancelLabel}</button>
          <button className="btn confirm-ok" onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</button>
        </div>
      </div>
    </>
  );
}

// ── Reorder Dialog ────────────────────────────────────────────────

interface OrderItem {
  id: string;
  order: number;
  label: string;
  displayCat: string;
  color: string;
  isInclude: boolean;
}

function ReorderDialog({ item, allItems, onReorder, onClose }: {
  item: OrderItem;
  allItems: OrderItem[];
  onReorder: (nodeId: string, targetOrder: number, placement: 'above' | 'below') => void;
  onClose: () => void;
}) {
  const [targetStr, setTargetStr] = useState('');
  const maxOrder = allItems.length - 1;

  // Clamp parsed value to [0, maxOrder]
  const rawNum = parseInt(targetStr, 10);
  const clamped = isNaN(rawNum) ? NaN : Math.max(0, Math.min(rawNum, maxOrder));
  const targetItem = !isNaN(clamped) ? allItems.find(it => it.order === clamped) : undefined;
  const isValid = targetItem != null && targetItem.id !== item.id;

  // Handle input: strip non-digits, clamp
  const handleInput = (v: string) => {
    const cleaned = v.replace(/[^0-9]/g, '');
    if (cleaned === '') { setTargetStr(''); return; }
    const num = parseInt(cleaned, 10);
    const c = Math.max(0, Math.min(num, maxOrder));
    setTargetStr(String(c));
  };

  // Build visual preview list
  const buildPreview = (placement: 'above' | 'below') => {
    if (!isValid || !targetItem) return null;
    const others = allItems.filter(it => it.id !== item.id);
    const tIdx = others.findIndex(it => it.id === targetItem.id);
    if (tIdx < 0) return null;
    const insertIdx = placement === 'above' ? tIdx : tIdx + 1;
    const preview = [...others];
    preview.splice(insertIdx, 0, item);
    // Show a window around the insertion point (3 above, 3 below)
    const start = Math.max(0, insertIdx - 3);
    const end = Math.min(preview.length, insertIdx + 4);
    const slice = preview.slice(start, end);
    return (
      <div style={{ fontSize: 10, lineHeight: 1.6, margin: '4px 0 2px', fontFamily: 'Consolas, monospace' }}>
        {start > 0 && <div style={{ color: '#888' }}>...</div>}
        {slice.map((it, i) => {
          const isMoving = it.id === item.id;
          return (
            <div key={it.id + '-' + i} style={{
              padding: '1px 6px',
              borderRadius: 3,
              background: isMoving ? it.color + '33' : 'transparent',
              color: isMoving ? it.color : '#888',
              fontWeight: isMoving ? 700 : 400,
              border: isMoving ? `1px dashed ${it.color}` : '1px solid transparent',
            }}>
              {isMoving ? '\u2192 ' : '  '}{it.displayCat} {it.label}
            </div>
          );
        })}
        {end < preview.length && <div style={{ color: '#888' }}>...</div>}
      </div>
    );
  };

  return (
    <>
      <div className="confirm-backdrop" onClick={onClose} />
      <div className="confirm-dialog" style={{ minWidth: 360, maxWidth: 440 }}>
        <div className="confirm-msg" style={{ marginBottom: 8 }}>
          Reorder <b>{item.displayCat} {item.label}</b>
          <span style={{ fontSize: 11, color: '#6aa3d9' }}> &nbsp;(current: #{item.order})</span>
        </div>
        <div style={{ marginBottom: 10 }}>
          <label style={{ fontSize: 12 }}>Move to position:&nbsp;</label>
          <input
            autoFocus
            type="text"
            inputMode="numeric"
            value={targetStr}
            onChange={e => handleInput(e.target.value)}
            onKeyDown={e => e.stopPropagation()}
            placeholder={`0\u2013${maxOrder}`}
            style={{ width: 50, fontSize: 12, padding: '2px 4px', textAlign: 'center' }}
          />
          {isValid && targetItem && (
            <span style={{ fontSize: 11, color: '#6aa3d9', marginLeft: 8 }}>
              Target: #{targetItem.order} {targetItem.displayCat} {targetItem.label}
            </span>
          )}
        </div>

        {isValid && (
          <div style={{ display: 'flex', gap: 16 }}>
            {/* Above preview */}
            <div style={{ flex: 1 }}>
              <button className="btn confirm-ok" style={{ width: '100%', marginBottom: 4 }}
                onClick={() => { onReorder(item.id, clamped, 'above'); onClose(); }}>
                Place Above
              </button>
              {buildPreview('above')}
            </div>
            {/* Below preview */}
            <div style={{ flex: 1 }}>
              <button className="btn confirm-ok" style={{ width: '100%', marginBottom: 4 }}
                onClick={() => { onReorder(item.id, clamped, 'below'); onClose(); }}>
                Place Below
              </button>
              {buildPreview('below')}
            </div>
          </div>
        )}

        <div style={{ textAlign: 'right', marginTop: 10 }}>
          <button className="btn confirm-cancel" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </>
  );
}

// ── Pane Context Menu (right-click empty space) ───────────────────

const PANE_CATEGORIES: { label: string; items: { label: string; type: string }[] }[] = [
  { label: 'Functions', items: [
    { label: 'void function', type: 'func-void' },
    { label: 'int function', type: 'func-int' },
    { label: 'float function', type: 'func-float' },
    { label: 'double function', type: 'func-double' },
    { label: 'bool function', type: 'func-bool' },
    { label: 'char function', type: 'func-char' },
  ] },
  { label: 'Data Types', items: [
    { label: 'class', type: 'data-class' },
    { label: 'struct', type: 'data-struct' },
    { label: 'union', type: 'data-union' },
    { label: 'enum', type: 'data-enum' },
  ] },
  { label: 'Organization', items: [
    { label: 'namespace', type: 'org-namespace' },
  ] },
  { label: 'Flow Control', items: [
    { label: 'if', type: 'flow-if' },
    { label: 'for', type: 'flow-for' },
    { label: 'while', type: 'flow-while' },
    { label: 'switch', type: 'flow-switch' },
    { label: 'try/catch', type: 'flow-try' },
  ] },
  { label: 'Libraries', items: [
    { label: 'Add #include node', type: '_include' },
  ] },
  { label: 'Empty Template', items: [
    { label: 'Empty Template', type: '_empty' },
  ] },
];

function PaneContextMenu({ x, y, onClose, onAddNode, hasCopied, onPaste, onUndo, onRedo }: {
  x: number; y: number;
  onClose: () => void;
  onAddNode: (type: string) => void;
  hasCopied: boolean;
  onPaste: () => void;
  onUndo: () => void;
  onRedo: () => void;
}) {
  // null = top level, 'new' = category list, number = subcategory
  const [level, setLevel] = useState<null | 'new' | number>(null);

  return (
    <>
      <div className="ctx-backdrop" onClick={onClose} onContextMenu={e => { e.preventDefault(); onClose(); }} />
      <div className="ctx-menu" style={{ left: x, top: y }}>
        {level === null ? (
          // Top level: New Node / Paste Node / Undo / Redo
          <>
            <div className="ctx-item" onClick={() => setLevel('new')}>New Node ►</div>
            <div className="ctx-separator" />
            <div className={`ctx-item${hasCopied ? '' : ' ctx-item-disabled'}`}
              onClick={() => { if (hasCopied) { onPaste(); onClose(); } }}
              style={hasCopied ? {} : { opacity: 0.4, cursor: 'default' }}>
              Paste Node
            </div>
            <div className="ctx-separator" />
            <div className="ctx-item" onClick={() => { onUndo(); onClose(); }}>Undo</div>
            <div className="ctx-item" onClick={() => { onRedo(); onClose(); }}>Redo</div>
          </>
        ) : level === 'new' ? (
          // Category list
          <>
            <div className="ctx-item" style={{ fontWeight: 600 }} onClick={() => setLevel(null)}>← Back</div>
            <div className="ctx-separator" />
            {PANE_CATEGORIES.map((cat, i) => (
              <div key={i}>
                {i > 0 && <div className="ctx-separator" />}
                <div className="ctx-item" onClick={() => {
                  if (cat.items.length === 1) {
                    onAddNode(cat.items[0].type); onClose();
                  } else {
                    setLevel(i);
                  }
                }}>
                  {cat.label} {cat.items.length > 1 ? '►' : ''}
                </div>
              </div>
            ))}
          </>
        ) : (
          // Subcategory items
          <>
            <div className="ctx-item" style={{ fontWeight: 600 }} onClick={() => setLevel('new')}>← Back</div>
            <div className="ctx-separator" />
            <div className="ctx-group-label">{PANE_CATEGORIES[level as number].label}</div>
            {PANE_CATEGORIES[level as number].items.map((it, i) => (
              <div key={i} className="ctx-item" onClick={() => { onAddNode(it.type); onClose(); }}>
                {it.label}
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

function ThemeColorControl({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = () => {
    const normalized = normalizeHexColor(draft);
    if (normalized) {
      onChange(normalized);
      setDraft(normalized);
    } else {
      setDraft(value);
    }
  };

  return (
    <div className="theme-control-row">
      <div className="theme-control-label">{label}</div>
      <div className="theme-control-inputs">
        <input
          className="theme-color-picker"
          type="color"
          value={value}
          onChange={e => {
            onChange(e.target.value.toUpperCase());
            setDraft(e.target.value.toUpperCase());
          }}
        />
        <input
          className="theme-color-text"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === 'Enter') commit();
          }}
        />
      </div>
    </div>
  );
}

type ConfigCloseReason = 'outside' | 'escape' | 'button';

function ConfigOverlay({
  config,
  draft,
  onDraftChange,
  onSave,
  onRequestClose,
}: {
  config: UiConfig;
  draft: UiConfig;
  onDraftChange: (next: UiConfig) => void;
  onSave: () => void;
  onRequestClose: (reason: ConfigCloseReason) => void;
}) {
  const hasChanges = !uiConfigEquals(draft, config);

  const updateTheme = (key: keyof UiTheme, value: string) => {
    onDraftChange({
      ...draft,
      theme: {
        ...draft.theme,
        [key]: value,
      },
    });
  };

  const resetDraft = () => {
    onDraftChange(makeDefaultUiConfig());
  };

  const previewCards = [
    { label: 'Function', border: draft.theme.functionColor, fill: draft.theme.functionFill },
    { label: 'Entry', border: draft.theme.entryColor, fill: draft.theme.entryFill },
    { label: 'Container', border: draft.theme.containerColor, fill: draft.theme.containerFill },
    { label: 'Namespace', border: draft.theme.namespaceColor, fill: draft.theme.namespaceFill },
    { label: 'Control', border: draft.theme.controlColor, fill: draft.theme.controlFill },
    { label: 'Include', border: draft.theme.includeColor, fill: draft.theme.includeFill },
    { label: 'File Header', border: draft.theme.fileHeaderColor, fill: draft.theme.fileHeaderFill },
    { label: 'Dead Code', border: draft.theme.deadColor, fill: draft.theme.deadFill },
  ];

  return (
    <>
      <div className="config-overlay-backdrop" onClick={() => onRequestClose('outside')} />
      <div className="config-overlay" onClick={e => e.stopPropagation()}>
        <div className="config-overlay-header">
          <div className="config-overlay-title">Visual Theme & UI Settings</div>
          <button className="btn btn-sec" onClick={() => onRequestClose('button')}>Close</button>
        </div>

        <div className="config-overlay-body">
          <div className="config-editor-pane">
            <div className="config-section">
              <div className="config-section-title">Node Colors</div>
              <ThemeColorControl label="Function Border" value={draft.theme.functionColor} onChange={v => updateTheme('functionColor', v)} />
              <ThemeColorControl label="Function Fill" value={draft.theme.functionFill} onChange={v => updateTheme('functionFill', v)} />
              <ThemeColorControl label="Entry Border" value={draft.theme.entryColor} onChange={v => updateTheme('entryColor', v)} />
              <ThemeColorControl label="Entry Fill" value={draft.theme.entryFill} onChange={v => updateTheme('entryFill', v)} />
              <ThemeColorControl label="Container Border" value={draft.theme.containerColor} onChange={v => updateTheme('containerColor', v)} />
              <ThemeColorControl label="Container Fill" value={draft.theme.containerFill} onChange={v => updateTheme('containerFill', v)} />
              <ThemeColorControl label="Namespace Border" value={draft.theme.namespaceColor} onChange={v => updateTheme('namespaceColor', v)} />
              <ThemeColorControl label="Namespace Fill" value={draft.theme.namespaceFill} onChange={v => updateTheme('namespaceFill', v)} />
              <ThemeColorControl label="Control Border" value={draft.theme.controlColor} onChange={v => updateTheme('controlColor', v)} />
              <ThemeColorControl label="Control Fill" value={draft.theme.controlFill} onChange={v => updateTheme('controlFill', v)} />
              <ThemeColorControl label="Include Border" value={draft.theme.includeColor} onChange={v => updateTheme('includeColor', v)} />
              <ThemeColorControl label="Include Fill" value={draft.theme.includeFill} onChange={v => updateTheme('includeFill', v)} />
              <ThemeColorControl label="File Header Border" value={draft.theme.fileHeaderColor} onChange={v => updateTheme('fileHeaderColor', v)} />
              <ThemeColorControl label="File Header Fill" value={draft.theme.fileHeaderFill} onChange={v => updateTheme('fileHeaderFill', v)} />
              <ThemeColorControl label="Dead Code Border" value={draft.theme.deadColor} onChange={v => updateTheme('deadColor', v)} />
              <ThemeColorControl label="Dead Code Fill" value={draft.theme.deadFill} onChange={v => updateTheme('deadFill', v)} />
            </div>

            <div className="config-section">
              <div className="config-section-title">Text & Action Colors</div>
              <ThemeColorControl label="Primary Text" value={draft.theme.textPrimary} onChange={v => updateTheme('textPrimary', v)} />
              <ThemeColorControl label="Secondary Text" value={draft.theme.textSecondary} onChange={v => updateTheme('textSecondary', v)} />
              <ThemeColorControl label="Muted Text" value={draft.theme.textMuted} onChange={v => updateTheme('textMuted', v)} />
              <ThemeColorControl label="Action Color" value={draft.theme.actionColor} onChange={v => updateTheme('actionColor', v)} />
              <ThemeColorControl label="Action Hover" value={draft.theme.actionHover} onChange={v => updateTheme('actionHover', v)} />
            </div>
          </div>

          <div className="config-preview-pane">
            <div className="config-section-title">Preview</div>
            <div className="theme-preview-grid">
              {previewCards.map(card => (
                <div
                  key={card.label}
                  className="theme-preview-card"
                  style={{ borderColor: card.border, background: card.fill }}
                >
                  <div className="theme-preview-title" style={{ color: card.border }}>{card.label}</div>
                  <div className="theme-preview-line" style={{ color: draft.theme.textPrimary }}>sampleNode()</div>
                  <div className="theme-preview-line" style={{ color: draft.theme.textSecondary }}>int value = 42;</div>
                  <div className="theme-preview-line" style={{ color: draft.theme.textMuted }}>// preview text</div>
                </div>
              ))}
            </div>

            <div className="theme-preview-actions">
              <button className="theme-preview-action" style={{ background: draft.theme.actionColor }}>
                + add
              </button>
              <div className="theme-preview-hover" style={{ color: draft.theme.actionHover }}>
                hover color sample
              </div>
            </div>
          </div>
        </div>

        <div className="config-overlay-footer">
          <div className="config-overlay-actions">
            <button className="btn" onClick={onSave} disabled={!hasChanges}>Save & Close</button>
            <button className="btn btn-sec" onClick={resetDraft}>Reset Defaults</button>
          </div>
          <button className="btn btn-sec" onClick={() => onRequestClose('button')}>Cancel</button>
        </div>
      </div>
    </>
  );
}
// ── Ensure all nodes have order numbers ───────────────────────────────
function ensureNodeOrders(graph: ViewerGraph): ViewerGraph {
  let g = { ...graph };
  // Include node gets order 0 by default
  if (g.combinedInclude && g.combinedInclude.order == null) {
    g = { ...g, combinedInclude: { ...g.combinedInclude, order: 0 } };
  }
  const startIdx = g.combinedInclude ? 1 : 0;
  const needsOrder = g.nodes.some(n => n.order == null);
  if (!needsOrder) return g;
  return {
    ...g,
    nodes: g.nodes.map((n, i) => n.order != null ? n : { ...n, order: startIdx + i }),
  };
}

// ── FlowInner ─────────────────────────────────────────────────────────

function FlowInner({ initialGraph }: { initialGraph: ViewerGraph }) {
  const storageKey = `vs-graph-${initialGraph.name}`;

  const [graphData, setGraphData] = useState<ViewerGraph>(() => {
    // In VS Code mode skip localStorage — state lives in WebView memory (retainContextWhenHidden)
    if (!vscodeApi) {
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved) {
          const parsed = JSON.parse(saved) as ViewerGraph;
          if (parsed.name === initialGraph.name) {
            const ordered = ensureNodeOrders(parsed);
            const recomputed = recomputeGraph(ordered);
            return { ...recomputed, sourceCode: reconstructSource(recomputed) };
          }
        }
      } catch { /* ignore parse errors */ }
    }
    const ordered = ensureNodeOrders(initialGraph);
    const recomputed = recomputeGraph(ordered);
    return { ...recomputed, sourceCode: reconstructSource(recomputed) };
  });
  const [expandedSet, setExpandedSet] = useState<Set<string>>(new Set());
  const [fullViewSet, setFullViewSet] = useState<Set<string>>(new Set());
  const [selectedNode, setSelectedNode] = useState<ViewerNode | null>(null);
  const [highlightLines, setHighlightLines] = useState<{ start: number; end: number } | undefined>();
  const [showCode, setShowCode] = useState(true);
  const [showConfigMenu, setShowConfigMenu] = useState(false);
  const [uiConfig, setUiConfig] = useState<UiConfig>(() => loadUiConfig());
  const [uiDraftConfig, setUiDraftConfig] = useState<UiConfig | null>(null);
  const [ctxMenu, setCtxMenu] = useState<CtxState | null>(null);
  const [catDropdown, setCatDropdown] = useState<{ x: number; y: number; nodeId: string } | null>(null);
  const [paneCtxMenu, setPaneCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [confirmState, setConfirmState] = useState<{
    message: string;
    onConfirm: () => void;
    onCancel?: () => void;
    confirmLabel?: string;
    cancelLabel?: string;
  } | null>(null);
  const [reorderState, setReorderState] = useState<{ nodeId: string } | null>(null);
  const [clipboard, setClipboard] = useState<ViewerNode | null>(null);
  const [editCommentIdx, setEditCommentIdx] = useState<number | null>(null);
  const [generation, setGeneration] = useState(0);
  const { fitView, screenToFlowPosition } = useReactFlow();

  const closeConfigOverlay = useCallback(() => {
    setShowConfigMenu(false);
    setUiDraftConfig(null);
  }, []);

  const openConfigOverlay = useCallback(() => {
    setUiDraftConfig(cloneUiConfig(uiConfig));
    setShowConfigMenu(true);
  }, [uiConfig]);

  const saveAndCloseConfigOverlay = useCallback(() => {
    if (uiDraftConfig) {
      setUiConfig(cloneUiConfig(uiDraftConfig));
    }
    closeConfigOverlay();
  }, [uiDraftConfig, closeConfigOverlay]);

  const requestCloseConfigOverlay = useCallback((reason: ConfigCloseReason) => {
    if (!showConfigMenu) return;

    const draft = uiDraftConfig ?? cloneUiConfig(uiConfig);
    if (uiConfigEquals(draft, uiConfig)) {
      closeConfigOverlay();
      return;
    }

    if (reason === 'outside' || reason === 'escape') {
      setConfirmState({
        message: 'Keep visual theme changes?',
        confirmLabel: 'Keep',
        cancelLabel: 'Discard',
        onConfirm: () => {
          setUiConfig(cloneUiConfig(draft));
          closeConfigOverlay();
        },
        onCancel: closeConfigOverlay,
      });
      return;
    }

    closeConfigOverlay();
  }, [showConfigMenu, uiDraftConfig, uiConfig, closeConfigOverlay]);

  // ── Global visual config: persist + live CSS vars ──
  useEffect(() => {
    try {
      localStorage.setItem(UI_CONFIG_STORAGE_KEY, JSON.stringify(uiConfig));
    } catch {
      // ignore storage failures
    }

    document.body.classList.add('cfg-cursor-visibility');
    document.body.classList.add('cfg-field-contrast');

    document.body.style.setProperty('--vs-node-text', uiConfig.theme.textPrimary);
    document.body.style.setProperty('--vs-node-subtle', uiConfig.theme.textSecondary);
    document.body.style.setProperty('--vs-node-muted', uiConfig.theme.textMuted);
    document.body.style.setProperty('--vs-add-btn', uiConfig.theme.actionColor);
    document.body.style.setProperty('--vs-add-btn-hover', uiConfig.theme.actionHover);

    return () => {
      document.body.classList.remove('cfg-cursor-visibility');
      document.body.classList.remove('cfg-field-contrast');
      document.body.style.removeProperty('--vs-node-text');
      document.body.style.removeProperty('--vs-node-subtle');
      document.body.style.removeProperty('--vs-node-muted');
      document.body.style.removeProperty('--vs-add-btn');
      document.body.style.removeProperty('--vs-add-btn-hover');
    };
  }, [uiConfig]);

  // ── Auto-save to localStorage (skip in VS Code mode) ──
  useEffect(() => {
    if (vscodeApi) return;
    try {
      // Strip non-serializable fields (callbacks, functions) — they get added back by toReactFlowData
      const toSave = { ...graphData };
      delete toSave.sourceCode; // Will be reconstructed on load
      localStorage.setItem(storageKey, JSON.stringify(toSave));
    } catch { /* quota exceeded — ignore */ }
  }, [graphData, storageKey]);

  // ── VS Code: auto-sync reconstructed source back to the C++ file ──
  const lastSyncedSource = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!vscodeApi || !graphData.sourceCode) return;
    // Only sync if source actually changed
    if (graphData.sourceCode === lastSyncedSource.current) return;
    lastSyncedSource.current = graphData.sourceCode;
    vscodeApi.postMessage({ type: 'syncSource', code: graphData.sourceCode });
  }, [graphData.sourceCode]);

  // ── Undo / Redo ──
  const historyRef = useRef<ViewerGraph[]>([]);
  const futureRef = useRef<ViewerGraph[]>([]);

  // Reset to original (discard saved changes)
  const resetToOriginal = useCallback(() => {
    localStorage.removeItem(storageKey);
    const ordered = ensureNodeOrders(initialGraph);
    const recomputed = recomputeGraph(ordered);
    setGraphData({ ...recomputed, sourceCode: reconstructSource(recomputed) });
    historyRef.current = [];
    futureRef.current = [];
    setGeneration(g => g + 1);
  }, [initialGraph, storageKey]);

  const commitChange = useCallback((updater: (prev: ViewerGraph) => ViewerGraph) => {
    setGeneration(g => g + 1);
    setGraphData(prev => {
      historyRef.current = [...historyRef.current, prev];
      futureRef.current = [];
      const next = updater(prev);
      // Recompute dead code, calls, colors, edges; then sync source
      const recomputed = recomputeGraph(next);
      return { ...recomputed, sourceCode: reconstructSource(recomputed) };
    });
  }, []);

  const undo = useCallback(() => {
    setGraphData(prev => {
      const h = historyRef.current;
      if (h.length === 0) return prev;
      futureRef.current = [prev, ...futureRef.current];
      const last = h[h.length - 1];
      historyRef.current = h.slice(0, -1);
      return last;
    });
  }, []);

  const redo = useCallback(() => {
    setGraphData(prev => {
      const f = futureRef.current;
      if (f.length === 0) return prev;
      historyRef.current = [...historyRef.current, prev];
      const next = f[0];
      futureRef.current = f.slice(1);
      return next;
    });
  }, []);

  // ── Node editing callbacks (all stable) ──
  const onUpdateNode = useCallback((nodeId: string, patch: Partial<ViewerNode>) => {
    commitChange(prev => {
      const node = prev.nodes.find(n => n.id === nodeId);
      if (!node) return { ...prev, nodes: prev.nodes.map(n => n.id === nodeId ? { ...n, ...patch } : n) };

      const updated = { ...node, ...patch };

      // Auto-detect category when an empty/custom template node gets bodyLines
      if (patch.bodyLines && !node.label.trim()) {
        const fullCode = (updated.bodyLines ?? []).join('\n');
        if (fullCode.trim()) {
          const detected = parseCodeSnippet(fullCode);
          if (detected.label && detected.label.trim()) {
            // Merge detected fields onto the node
            const autoDetected = {
              ...updated,
              label: detected.label,
              category: detected.category ?? updated.category,
              inputs: detected.inputs ?? updated.inputs,
              outputs: detected.outputs ?? updated.outputs,
              bodyLines: detected.bodyLines ?? updated.bodyLines,
              returnExpr: detected.returnExpr,
              comment: detected.comment ?? updated.comment,
              isEntry: detected.isEntry ?? updated.isEntry,
              metadata: detected.metadata ? { ...updated.metadata, ...detected.metadata } : updated.metadata,
            };
            return { ...prev, nodes: prev.nodes.map(n => n.id === nodeId ? autoDetected : n) };
          }
        }
      }

      return { ...prev, nodes: prev.nodes.map(n => n.id === nodeId ? updated : n) };
    });
  }, [commitChange]);

  const onToggleExpand = useCallback((id: string) => {
    setExpandedSet(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const onToggleFullView = useCallback((id: string) => {
    setFullViewSet(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const onContextMenu = useCallback((e: React.MouseEvent, nodeId: string) => {
    setCtxMenu({ x: e.clientX, y: e.clientY, nodeId });
    closeConfigOverlay();
    setCatDropdown(null);
    setPaneCtxMenu(null);
  }, [closeConfigOverlay]);

  const onLibContextMenu = useCallback((e: React.MouseEvent, nodeId: string, idx: number) => {
    setCtxMenu({ x: e.clientX, y: e.clientY, nodeId, libIndex: idx });
    closeConfigOverlay();
    setCatDropdown(null);
    setPaneCtxMenu(null);
  }, [closeConfigOverlay]);

  const onCategoryClick = useCallback((e: React.MouseEvent, nodeId: string) => {
    setCatDropdown({ x: e.clientX, y: e.clientY, nodeId });
    closeConfigOverlay();
    setCtxMenu(null);
  }, [closeConfigOverlay]);

  const onReorder = useCallback((id: string) => {
    setReorderState({ nodeId: id });
  }, []);

  // The include node also triggers reorder using its special ID
  const onReorderInclude = useCallback(() => {
    if (graphData.combinedInclude) {
      setReorderState({ nodeId: graphData.combinedInclude.id });
    }
  }, [graphData]);

  // Build unified order list (include + nodes) for reorder purposes
  const buildOrderedList = useCallback((graph: ViewerGraph): { id: string; order: number; label: string; displayCat: string; color: string; isInclude: boolean }[] => {
    const items: { id: string; order: number; label: string; displayCat: string; color: string; isInclude: boolean }[] = [];
    if (graph.combinedInclude) {
      items.push({
        id: graph.combinedInclude.id,
        order: graph.combinedInclude.order ?? 0,
        label: 'INCLUDE',
        displayCat: 'INCLUDE',
        color: '#9B59B6',
        isInclude: true,
      });
    }
    for (const n of graph.nodes) {
      items.push({
        id: n.id,
        order: n.order ?? 0,
        label: n.label || '(unnamed)',
        displayCat: displayCategory(n),
        color: n.color,
        isInclude: false,
      });
    }
    items.sort((a, b) => a.order - b.order);
    return items;
  }, []);

  const applyReorder = useCallback((nodeId: string, targetOrder: number, placement: 'above' | 'below') => {
    commitChange(prev => {
      const items = buildOrderedList(prev);
      const movingIdx = items.findIndex(it => it.id === nodeId);
      const targetIdx = items.findIndex(it => it.order === targetOrder);
      if (movingIdx < 0 || targetIdx < 0) return prev;
      const moving = items.splice(movingIdx, 1)[0];
      const newTargetIdx = items.findIndex(it => it.order === targetOrder);
      if (newTargetIdx < 0) return prev;
      const insertIdx = placement === 'above' ? newTargetIdx : newTargetIdx + 1;
      items.splice(insertIdx, 0, moving);
      // Re-index orders
      const orderMap = new Map(items.map((it, i) => [it.id, i]));
      const newNodes = prev.nodes.map(n => ({ ...n, order: orderMap.get(n.id) ?? n.order ?? 0 }));
      const newInclude = prev.combinedInclude
        ? { ...prev.combinedInclude, order: orderMap.get(prev.combinedInclude.id) ?? prev.combinedInclude.order ?? 0 }
        : prev.combinedInclude;
      return { ...prev, nodes: newNodes, combinedInclude: newInclude };
    });
  }, [commitChange, buildOrderedList]);

  // Include callbacks
  const onUpdateLibrary = useCallback((idx: number, val: string) => {
    commitChange(prev => {
      if (!prev.combinedInclude) return prev;
      const libs = [...prev.combinedInclude.libraries];
      const cmts = [...(prev.combinedInclude.comments ?? libs.map(() => null))];
      if (val.trim() === '') { libs.splice(idx, 1); cmts.splice(idx, 1); } else { libs[idx] = val; }
      return { ...prev, combinedInclude: { ...prev.combinedInclude, libraries: libs, comments: cmts.some(c => c != null) ? cmts : undefined } };
    });
  }, [commitChange]);

  const onAddLibrary = useCallback(() => {
    commitChange(prev => {
      if (!prev.combinedInclude) return prev;
      const cmts = prev.combinedInclude.comments ? [...prev.combinedInclude.comments, null] : undefined;
      return { ...prev, combinedInclude: { ...prev.combinedInclude, libraries: [...prev.combinedInclude.libraries, ''], comments: cmts } };
    });
  }, [commitChange]);

  const onRemoveLibrary = useCallback((idx: number) => {
    commitChange(prev => {
      if (!prev.combinedInclude) return prev;
      const libs = prev.combinedInclude.libraries.filter((_, i) => i !== idx);
      // If no libraries remain, delete the entire include node
      if (libs.length === 0) {
        const sorted = [...prev.nodes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const reindexed = sorted.map((n, i) => ({ ...n, order: i }));
        return { ...prev, combinedInclude: undefined, nodes: reindexed };
      }
      const cmts = prev.combinedInclude.comments?.filter((_, i) => i !== idx);
      return { ...prev, combinedInclude: { ...prev.combinedInclude, libraries: libs, comments: cmts?.some(c => c != null) ? cmts : undefined } };
    });
  }, [commitChange]);

  const onUpdateLibComment = useCallback((idx: number, comment: string | null) => {
    setEditCommentIdx(null);
    commitChange(prev => {
      if (!prev.combinedInclude) return prev;
      const cmts = [...(prev.combinedInclude.comments ?? prev.combinedInclude.libraries.map(() => null))];
      cmts[idx] = comment;
      return { ...prev, combinedInclude: { ...prev.combinedInclude, comments: cmts.some(c => c != null) ? cmts : undefined } };
    });
  }, [commitChange]);

  // Delete node (removes node and its edges, re-indexes orders)
  const deleteNode = useCallback((nodeId: string) => {
    commitChange(prev => {
      const remaining = prev.nodes.filter(n => n.id !== nodeId);
      const edges = prev.edges.filter(e => e.from !== nodeId && e.to !== nodeId);
      // Re-index orders for all items (include + nodes)
      const startIdx = prev.combinedInclude ? 1 : 0;
      const sorted = [...remaining].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const reindexed = sorted.map((n, i) => ({ ...n, order: startIdx + i }));
      return { ...prev, nodes: reindexed, edges };
    });
  }, [commitChange]);

  // Paste node at center of viewport
  const pasteNode = useCallback((clipNode?: ViewerNode) => {
    const src = clipNode || clipboard;
    if (!src) return;
    const id = `node_${Date.now()}`;
    const ts = Date.now();
    // Place near center of viewport
    const pos = screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    const newNode: ViewerNode = {
      ...src,
      id,
      inputs: src.inputs.map((p, i) => ({ ...p, id: ts + i })),
      outputs: src.outputs.map((p, i) => ({ ...p, id: ts + 100 + i })),
      position: { x: pos.x + 30, y: pos.y + 30 },
      metadata: { ...src.metadata, _userPlaced: true },
      isEntry: false,
    };
    commitChange(prev => {
      const maxOrder = Math.max(-1, ...prev.nodes.map(n => n.order ?? -1));
      return { ...prev, nodes: [...prev.nodes, { ...newNode, order: maxOrder + 1 }] };
    });
  }, [clipboard, commitChange, screenToFlowPosition]);

  // Keyboard shortcuts (Undo/Redo, Delete, Copy, Paste, Escape) — placed after deleteNode to avoid TDZ
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      const isEditing = tag === 'input' || tag === 'textarea';

      // Undo/Redo (always, unless editing text)
      if (!isEditing) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
        if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
      }

      // Ctrl+C — copy selected node
      if ((e.ctrlKey || e.metaKey) && e.key === 'c' && !isEditing && selectedNode) {
        setClipboard({ ...selectedNode });
        return;
      }

      // Ctrl+V — always try system clipboard first, fall back to internal clipboard
      if ((e.ctrlKey || e.metaKey) && e.key === 'v' && !isEditing) {
        e.preventDefault();
        // Always try system clipboard first
        navigator.clipboard.readText().then(text => {
          if (text.trim()) {
            const id = `node_${Date.now()}`;
            const pos = screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
            const parsed = parseCodeSnippet(text);
            const pastedNode: ViewerNode = {
              id,
              label: parsed.label ?? '',
              category: parsed.category ?? 'FUNCTION',
              status: 'ok',
              color: '#95A5A6',
              fill: '#F2F3F4',
              borderStyle: 'solid',
              inputs: parsed.inputs ?? [],
              outputs: parsed.outputs ?? [],
              isDeadCode: true,
              isEntry: parsed.isEntry ?? false,
              bodyLines: parsed.bodyLines ?? text.split('\n'),
              returnExpr: parsed.returnExpr,
              comment: parsed.comment,
              calls: [],
              position: { x: pos.x, y: pos.y },
              metadata: { ...(parsed.metadata ?? {}), _userPlaced: true },
            };
            commitChange(prev => {
              const maxOrder = Math.max(-1, ...prev.nodes.map(n => n.order ?? -1));
              return { ...prev, nodes: [...prev.nodes, { ...pastedNode, order: maxOrder + 1 }] };
            });
          } else if (clipboard) {
            // System clipboard empty — fall back to internal clipboard
            pasteNode();
          }
        }).catch(() => {
          // Clipboard permission denied — fall back to internal clipboard
          if (clipboard) pasteNode();
        });
        return;
      }

      // DELETE key — delete selected node (with confirmation)
      if (e.key === 'Delete' && !isEditing && selectedNode) {
        e.preventDefault();
        const name = selectedNode.label || selectedNode.id;
        setConfirmState({
          message: `Are you sure you want to delete "${name}" node?`,
          onConfirm: () => { deleteNode(selectedNode.id); setSelectedNode(null); },
        });
        return;
      }

      // ESCAPE — universal cancel (priority order)
      if (e.key === 'Escape') {
        // 1. Close confirmation dialog
        if (confirmState) { setConfirmState(null); return; }
        // 1b. Close reorder dialog
        if (reorderState) { setReorderState(null); return; }
        // 1c. Close config popover
        if (showConfigMenu) { requestCloseConfigOverlay('escape'); return; }
        // 2. Close menus/dropdowns
        if (paneCtxMenu) { setPaneCtxMenu(null); return; }
        if (ctxMenu) { setCtxMenu(null); return; }
        if (catDropdown) { setCatDropdown(null); return; }
        // 3. If editing text, let the component handle it (don't prevent)
        if (isEditing) return;
        // 4. Deselect node
        if (selectedNode) { setSelectedNode(null); setHighlightLines(undefined); return; }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, selectedNode, confirmState, reorderState, showConfigMenu, paneCtxMenu, ctxMenu, catDropdown, deleteNode, clipboard, pasteNode, commitChange, screenToFlowPosition, requestCloseConfigOverlay]);

  // Add new node at screen position
  const addNewNode = useCallback((type: string, screenX: number, screenY: number) => {
    const pos = screenToFlowPosition({ x: screenX, y: screenY });

    // Special case: add include node
    if (type === '_include') {
      commitChange(prev => {
        if (prev.combinedInclude) return prev; // already exists
        // Include gets order 0, shift all existing nodes up by 1
        const shiftedNodes = prev.nodes.map(n => ({ ...n, order: (n.order ?? 0) + 1 }));
        return {
          ...prev,
          nodes: shiftedNodes,
          combinedInclude: {
            id: `include_${Date.now()}`,
            libraries: ['iostream'],
            order: 0,
          },
        };
      });
      setPaneCtxMenu(null);
      return;
    }

    const id = `node_${Date.now()}`;
    const ts = Date.now();

    // Create a minimal base node, then apply category change for consistent setup
    const isEmptyTemplate = type === '_empty';
    const baseNode: ViewerNode = {
      id,
      label: isEmptyTemplate ? '' : 'newFunction',
      category: isEmptyTemplate ? 'FUNCTION' : 'FUNCTION',
      status: 'ok',
      color: '#95A5A6',
      fill: '#F2F3F4',
      borderStyle: 'solid' as const,
      inputs: isEmptyTemplate ? [] : [{ id: ts, name: '', direction: 'input' as const, kind: 'exec' as const, typeLabel: 'exec' }],
      outputs: isEmptyTemplate ? [] : [{ id: ts + 1, name: '', direction: 'output' as const, kind: 'exec' as const, typeLabel: 'exec' }],
      isDeadCode: true,
      isEntry: false,
      bodyLines: [],
      calls: [],
      position: { x: pos.x, y: pos.y },
      metadata: { _userPlaced: true },
    };

    // Apply category change for proper colors, pins, etc. (same as dropdown)
    // Skip for empty template — it stays bare
    const newNode = isEmptyTemplate ? baseNode : (() => {
      const applied = applyCategoryChange(baseNode, type);
      return { ...applied, position: { x: pos.x, y: pos.y }, metadata: { ...baseNode.metadata }, isDeadCode: true };
    })();

    commitChange(prev => {
      const maxOrder = Math.max(-1, ...prev.nodes.map(n => n.order ?? -1));
      const ordered = { ...newNode, order: maxOrder + 1 };
      return { ...prev, nodes: [...prev.nodes, ordered] };
    });
    setPaneCtxMenu(null);
  }, [commitChange, screenToFlowPosition]);

  // Context menu actions
  const onCtxAction = useCallback((action: string, nodeId: string) => {
    if (action === 'add-comment') onUpdateNode(nodeId, { comment: '' });
    else if (action === 'remove-comment') onUpdateNode(nodeId, { comment: undefined });
    else if (action === 'add-return-comment') onUpdateNode(nodeId, { returnComment: '' });
    else if (action === 'remove-return-comment') onUpdateNode(nodeId, { returnComment: undefined });
    else if (action === 'toggle-expand') onToggleExpand(nodeId);
    else if (action === 'copy-node') {
      const node = graphData.nodes.find(n => n.id === nodeId);
      if (node) setClipboard({ ...node });
    }
    else if (action === 'delete-node') deleteNode(nodeId);
    else if (action === 'mark-entry') onUpdateNode(nodeId, { isEntry: true });
    else if (action === 'unmark-entry') onUpdateNode(nodeId, { isEntry: false });
    else if (action === 'undo') undo();
    else if (action === 'redo') redo();
    else if (action === 'delete-include') {
      commitChange(prev => {
        // Re-index node orders starting from 0 (no include anymore)
        const sorted = [...prev.nodes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const reindexed = sorted.map((n, i) => ({ ...n, order: i }));
        return { ...prev, combinedInclude: undefined, nodes: reindexed };
      });
    }
    else if (action === 'add-lib-comment' || action === 'edit-lib-comment') {
      const idx = ctxMenu?.libIndex;
      if (idx == null) return;
      // For add: ensure comments array has a slot; for edit: just trigger edit mode
      if (action === 'add-lib-comment') {
        commitChange(prev => {
          if (!prev.combinedInclude) return prev;
          const cmts = [...(prev.combinedInclude.comments ?? prev.combinedInclude.libraries.map(() => null))];
          if (cmts[idx] == null) cmts[idx] = '';
          return { ...prev, combinedInclude: { ...prev.combinedInclude, comments: cmts } };
        });
      }
      setEditCommentIdx(idx);
    }
    else if (action === 'remove-lib-comment') {
      const idx = ctxMenu?.libIndex;
      if (idx == null) return;
      commitChange(prev => {
        if (!prev.combinedInclude) return prev;
        const cmts = [...(prev.combinedInclude.comments ?? prev.combinedInclude.libraries.map(() => null))];
        cmts[idx] = null;
        return { ...prev, combinedInclude: { ...prev.combinedInclude, comments: cmts.some(c => c != null) ? cmts : undefined } };
      });
    }
    else if (action === 'remove-all-lib-comments') {
      commitChange(prev => {
        if (!prev.combinedInclude) return prev;
        return { ...prev, combinedInclude: { ...prev.combinedInclude, comments: undefined } };
      });
    }
  }, [onUpdateNode, onToggleExpand, deleteNode, undo, redo, commitChange, graphData, ctxMenu]);

  // Category selection
  const onCategorySelect = useCallback((selection: string) => {
    if (!catDropdown) return;
    const node = graphData.nodes.find(n => n.id === catDropdown.nodeId);
    if (!node) return;

    const doChange = () => {
      commitChange(prev => ({
        ...prev,
        nodes: prev.nodes.map(n => n.id === catDropdown.nodeId ? applyCategoryChange(n, selection) : n),
      }));
      setCatDropdown(null);
    };

    const loss = checkDataLoss(node, selection);
    if (loss.args || loss.ret) {
      const msg = `Switching will remove: ${loss.args ? 'arguments' : ''}${loss.args && loss.ret ? ' and ' : ''}${loss.ret ? 'return values' : ''}. Continue?`;
      setConfirmState({ message: msg, onConfirm: doChange });
      return;
    }

    doChange();
  }, [catDropdown, graphData, commitChange]);

  // ── Stable callbacks object ──
  const callbacks = useMemo<Callbacks>(() => ({
    onToggleExpand, onToggleFullView, onUpdateNode, onContextMenu, onLibContextMenu, onCategoryClick, onReorder, onReorderInclude,
    onUpdateLibrary, onAddLibrary, onRemoveLibrary, onUpdateLibComment,
  }), [onToggleExpand, onToggleFullView, onUpdateNode, onContextMenu, onLibContextMenu, onCategoryClick, onReorder, onReorderInclude, onUpdateLibrary, onAddLibrary, onRemoveLibrary, onUpdateLibComment]);

  // ── Build React Flow data ──
  const rfData = useMemo(
    () => toReactFlowData(graphData, expandedSet, fullViewSet, callbacks, generation, uiConfig.theme, editCommentIdx),
    [graphData, expandedSet, fullViewSet, callbacks, generation, uiConfig.theme, editCommentIdx],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(rfData.nodes);
  const [edges, setEdges] = useEdgesState(rfData.edges);

  // Sync on graph/expand changes (preserve dragged positions)
  useEffect(() => {
    const { nodes: newNodes, edges: newEdges } = toReactFlowData(graphData, expandedSet, fullViewSet, callbacks, generation, uiConfig.theme, editCommentIdx);
    setNodes(prev => {
      const posMap = new Map(prev.map(n => [n.id, n.position]));
      return newNodes.map(n => ({ ...n, position: posMap.get(n.id) ?? n.position }));
    });
    setEdges(newEdges);
  }, [graphData, expandedSet, fullViewSet, callbacks, generation, uiConfig.theme, setNodes, setEdges]);

  // Selection
  const onNodeClick = useCallback((_: React.MouseEvent, node: RFNode) => {
    const nd = graphData.nodes.find(n => n.id === node.id) ?? null;
    setSelectedNode(nd);
    setHighlightLines(nd?.errorLines);
  }, [graphData]);

  const onPaneClick = useCallback(() => {
    setSelectedNode(null);
    setHighlightLines(undefined);
    closeConfigOverlay();
    setCtxMenu(null);
    setCatDropdown(null);
    setPaneCtxMenu(null);
  }, [closeConfigOverlay]);

  const expandAll = useCallback(() => {
    setExpandedSet(new Set(graphData.nodes.filter(n => n.bodyLines && n.bodyLines.length > 0).map(n => n.id)));
  }, [graphData]);

  const collapseAll = useCallback(() => setExpandedSet(new Set()), []);

  // Category dropdown node
  const catNode = catDropdown ? graphData.nodes.find(n => n.id === catDropdown.nodeId) : null;

  return (
    <div className="app-root">
      <div className="header-bar">
        <div className="header-controls">
          <button className="btn" onClick={() => fitView({ padding: 0.15, duration: 300 })}>Fit All</button>
          <button className="btn btn-sec" onClick={expandAll}>Expand All</button>
          <button className="btn btn-sec" onClick={collapseAll}>Collapse All</button>
          <button className="btn btn-sec" onClick={() => setShowCode(v => !v)}>
            {showCode ? 'Hide Code' : 'Show Code'}
          </button>
          {vscodeApi && (
            <button className="btn btn-sec" onClick={() => vscodeApi.postMessage({ type: 'openDefaultView' })} title="Switch back to code editor">
              Code View
            </button>
          )}
          <button
            className="btn btn-sec"
            onClick={() => {
              if (showConfigMenu) {
                requestCloseConfigOverlay('button');
              } else {
                openConfigOverlay();
              }
              setCtxMenu(null);
              setCatDropdown(null);
              setPaneCtxMenu(null);
            }}
            title="Global visual settings"
          >
            Configs
          </button>
        </div>
        <div className="header-status">
          {graphData.nodes.length} nodes, {graphData.edges.length} edges
          {graphData.combinedInclude ? ` + ${graphData.combinedInclude.libraries.length} includes` : ''}
        </div>
      </div>

      <div className="main-area">
        <div className="graph-panel">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onNodeClick={onNodeClick}
            onPaneClick={onPaneClick}
            onPaneContextMenu={e => {
              e.preventDefault();
              setPaneCtxMenu({ x: e.clientX, y: e.clientY });
              closeConfigOverlay();
              setCtxMenu(null);
              setCatDropdown(null);
            }}
            nodeTypes={nodeTypes}
            fitView
            minZoom={0.1}
            maxZoom={3}
            zoomOnDoubleClick={false}
            nodesConnectable={false}
            edgesFocusable={false}
            edgesReconnectable={false}
            defaultEdgeOptions={{ type: 'smoothstep' }}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#444" gap={20} size={1} />
            <Controls position="bottom-right" />
            <div onDoubleClick={() => fitView({ padding: 0.15, duration: 300 })}>
            <MiniMap
              pannable
              nodeColor={n => {
                if (n.type === 'includeNode') return uiConfig.theme.includeColor;
                const d = n.data as unknown as ViewerNode | undefined;
                return d?.color ?? uiConfig.theme.functionColor;
              }}
              maskColor="rgba(30,30,30,0.85)"
              bgColor="#252526"
              style={{ border: '1px solid #3c3c3c', borderRadius: 4 }}
            />
            </div>
            <Panel position="bottom-left">
              <DetailPanel node={selectedNode} />
            </Panel>
          </ReactFlow>

          {ctxMenu && (
            <ContextMenu
              state={ctxMenu}
              graph={graphData}
              onClose={() => setCtxMenu(null)}
              onAction={onCtxAction}
              expandedSet={expandedSet}
            />
          )}

          {catDropdown && catNode && (
            <CategoryDropdown
              x={catDropdown.x}
              y={catDropdown.y}
              node={catNode}
              onSelect={onCategorySelect}
              onClose={() => setCatDropdown(null)}
            />
          )}

          {paneCtxMenu && (
            <PaneContextMenu
              x={paneCtxMenu.x}
              y={paneCtxMenu.y}
              onClose={() => setPaneCtxMenu(null)}
              onAddNode={cat => addNewNode(cat, paneCtxMenu.x, paneCtxMenu.y)}
              hasCopied={clipboard !== null}
              onPaste={() => pasteNode()}
              onUndo={undo}
              onRedo={redo}
            />
          )}

          {confirmState && (
            <ConfirmDialog
              message={confirmState.message}
              confirmLabel={confirmState.confirmLabel}
              cancelLabel={confirmState.cancelLabel}
              onConfirm={confirmState.onConfirm}
              onCancel={confirmState.onCancel}
              onClose={() => setConfirmState(null)}
            />
          )}

          {reorderState && (() => {
            const items = buildOrderedList(graphData);
            const rItem = items.find(it => it.id === reorderState.nodeId);
            if (!rItem) return null;
            return (
              <ReorderDialog
                item={rItem}
                allItems={items}
                onReorder={applyReorder}
                onClose={() => setReorderState(null)}
              />
            );
          })()}

          {showConfigMenu && uiDraftConfig && (
            <ConfigOverlay
              config={uiConfig}
              draft={uiDraftConfig}
              onDraftChange={setUiDraftConfig}
              onSave={saveAndCloseConfigOverlay}
              onRequestClose={requestCloseConfigOverlay}
            />
          )}
        </div>

        {showCode && (
          <div className="code-panel">
            <div className="code-header">
              <span>Source Code</span>
              <span className="code-lang">{graphData.language}</span>
            </div>
            <div className="code-scroll">
              <CodePanel source={graphData.sourceCode} highlightLines={highlightLines} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Top-level App ─────────────────────────────────────────────────────

declare global {
  interface Window { GRAPH_DATA?: ViewerGraph }
}

// Error boundary to show runtime errors instead of black screen
class ErrorBoundary extends Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (this.state.error) {
      return (
        <div style={{ color: '#f88', padding: 40, fontFamily: 'Consolas', background: '#1e1e1e', height: '100%' }}>
          <h2 style={{ color: '#ff6b6b', marginBottom: 16 }}>Runtime Error</h2>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{this.state.error.message}</pre>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 10, color: '#aaa', marginTop: 12 }}>{this.state.error.stack}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [graph, setGraph] = useState<ViewerGraph | null>(window.GRAPH_DATA ?? null);
  const [graphVersion, setGraphVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Listen for graph updates pushed from the VS Code extension
  useEffect(() => {
    if (!vscodeApi) return;
    const handler = (event: MessageEvent) => {
      const msg = event.data as { type: string; data?: ViewerGraph };
      if (msg.type === 'loadGraph' && msg.data) {
        setGraph(msg.data);
        setGraphVersion(v => v + 1);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  useEffect(() => {
    if (graph || vscodeApi) return; // already have data, or waiting for VS Code to push it
    fetch('./demo-viewer.json')
      .then(r => { if (r.ok) return r.json(); throw new Error('not found'); })
      .then((data: ViewerGraph) => setGraph(data))
      .catch(() => setError('Drop a .json viewer file here to load a graph.'));
  }, [graph]);

  useEffect(() => {
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          setGraph(JSON.parse(reader.result as string) as ViewerGraph);
          setError(null);
        } catch (err) {
          setError('Failed to parse JSON: ' + (err as Error).message);
        }
      };
      reader.readAsText(file);
    };
    const onDragOver = (e: DragEvent) => e.preventDefault();
    document.addEventListener('drop', onDrop);
    document.addEventListener('dragover', onDragOver);
    return () => { document.removeEventListener('drop', onDrop); document.removeEventListener('dragover', onDragOver); };
  }, []);

  if (!graph) {
    return (
      <div className="loading-screen">
        <div className="loading-box">
          <h1>Visual Scripting Viewer</h1>
          {error ? <p>{error}</p> : <p>Loading...</p>}
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
    <ReactFlowProvider>
      <FlowInner key={`graph-${graphVersion}`} initialGraph={graph} />
    </ReactFlowProvider>
    </ErrorBoundary>
  );
}
