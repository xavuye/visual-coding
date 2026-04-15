// ============================================================================
// App — main React Flow viewer with editing, context menu, smart edge routing
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

import type { ViewerGraph, ViewerNode } from './types';
import FunctionNode from './nodes/FunctionNode';
import IncludeNode from './nodes/IncludeNode';
import { computeLayout } from './layout';
import './styles.css';

// ── Node types ────────────────────────────────────────────────────────

const nodeTypes: NodeTypes = {
  functionNode: FunctionNode,
  includeNode: IncludeNode,
};

// ── Build React Flow nodes + edges from graph state ───────────────────

interface Callbacks {
  onToggleExpand: (id: string) => void;
  onUpdateNode: (id: string, patch: Partial<ViewerNode>) => void;
  onContextMenu: (e: React.MouseEvent, id: string) => void;
  onUpdateLibrary: (idx: number, val: string) => void;
  onAddLibrary: () => void;
  onRemoveLibrary: (idx: number) => void;
}

function toReactFlowData(
  graph: ViewerGraph,
  expandedSet: Set<string>,
  cb: Callbacks,
) {
  const layout = computeLayout(graph);
  const nodes: RFNode[] = [];
  const edges: RFEdge[] = [];

  // Include node
  if (graph.combinedInclude) {
    const pos = layout.positions.get(graph.combinedInclude.id) ?? { x: 80, y: 40 };
    nodes.push({
      id: graph.combinedInclude.id,
      type: 'includeNode',
      position: pos,
      data: {
        libraries: graph.combinedInclude.libraries,
        onUpdateLibrary: cb.onUpdateLibrary,
        onAddLibrary: cb.onAddLibrary,
        onRemoveLibrary: cb.onRemoveLibrary,
      },
    });
  }

  // Regular nodes
  for (const n of graph.nodes) {
    const pos = layout.positions.get(n.id) ?? { x: n.position.x, y: n.position.y };
    nodes.push({
      id: n.id,
      type: 'functionNode',
      position: pos,
      data: {
        ...n,
        expanded: expandedSet.has(n.id),
        onToggleExpand: cb.onToggleExpand,
        onUpdateNode: cb.onUpdateNode,
        onContextMenu: cb.onContextMenu,
      },
    });
  }

  // Edges — smart routing: call edges go to body lines / fallback
  for (const e of graph.edges) {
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

interface CtxState { x: number; y: number; nodeId: string }

function ContextMenu({ state, graph, onClose, onUpdateNode, onToggleExpand, expandedSet }: {
  state: CtxState;
  graph: ViewerGraph;
  onClose: () => void;
  onUpdateNode: (id: string, patch: Partial<ViewerNode>) => void;
  onToggleExpand: (id: string) => void;
  expandedSet: Set<string>;
}) {
  const node = graph.nodes.find(n => n.id === state.nodeId);
  if (!node) return null;

  const hasComment = node.comment != null;
  const hasBody = (node.bodyLines?.length ?? 0) > 0;
  const isExpanded = expandedSet.has(node.id);

  const items: { label: string; action: () => void }[] = [];

  if (!hasComment) {
    items.push({ label: 'Add Comment', action: () => { onUpdateNode(state.nodeId, { comment: '' }); onClose(); } });
  } else {
    items.push({ label: 'Remove Comment', action: () => { onUpdateNode(state.nodeId, { comment: undefined }); onClose(); } });
  }

  if (hasBody) {
    items.push({
      label: isExpanded ? 'Collapse' : 'Expand',
      action: () => { onToggleExpand(state.nodeId); onClose(); },
    });
  }

  return (
    <>
      <div className="ctx-backdrop" onClick={onClose} onContextMenu={e => { e.preventDefault(); onClose(); }} />
      <div className="ctx-menu" style={{ left: state.x, top: state.y }}>
        {items.map((it, i) => (
          <div key={i} className="ctx-item" onClick={it.action}>{it.label}</div>
        ))}
      </div>
    </>
  );
}

// ── FlowInner (needs ReactFlow context) ───────────────────────────────

function FlowInner({ initialGraph }: { initialGraph: ViewerGraph }) {
  const [graphData, setGraphData] = useState<ViewerGraph>(initialGraph);
  const [expandedSet, setExpandedSet] = useState<Set<string>>(new Set());
  const [selectedNode, setSelectedNode] = useState<ViewerNode | null>(null);
  const [highlightLines, setHighlightLines] = useState<{ start: number; end: number } | undefined>();
  const [showCode, setShowCode] = useState(true);
  const [ctxMenu, setCtxMenu] = useState<CtxState | null>(null);
  const { fitView } = useReactFlow();

  // ── Stable callbacks ──
  const onUpdateNode = useCallback((nodeId: string, patch: Partial<ViewerNode>) => {
    setGraphData(prev => ({
      ...prev,
      nodes: prev.nodes.map(n => n.id === nodeId ? { ...n, ...patch } : n),
    }));
  }, []);

  const onToggleExpand = useCallback((id: string) => {
    setExpandedSet(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const onContextMenu = useCallback((e: React.MouseEvent, nodeId: string) => {
    setCtxMenu({ x: e.clientX, y: e.clientY, nodeId });
  }, []);

  const onUpdateLibrary = useCallback((idx: number, val: string) => {
    setGraphData(prev => {
      if (!prev.combinedInclude) return prev;
      const libs = [...prev.combinedInclude.libraries];
      if (val.trim() === '') { libs.splice(idx, 1); } else { libs[idx] = val; }
      return { ...prev, combinedInclude: { ...prev.combinedInclude, libraries: libs } };
    });
  }, []);

  const onAddLibrary = useCallback(() => {
    setGraphData(prev => {
      if (!prev.combinedInclude) return prev;
      return { ...prev, combinedInclude: { ...prev.combinedInclude, libraries: [...prev.combinedInclude.libraries, ''] } };
    });
  }, []);

  const onRemoveLibrary = useCallback((idx: number) => {
    setGraphData(prev => {
      if (!prev.combinedInclude) return prev;
      return { ...prev, combinedInclude: { ...prev.combinedInclude, libraries: prev.combinedInclude.libraries.filter((_, i) => i !== idx) } };
    });
  }, []);

  // Stable callbacks object
  const callbacks = useMemo<Callbacks>(() => ({
    onToggleExpand, onUpdateNode, onContextMenu,
    onUpdateLibrary, onAddLibrary, onRemoveLibrary,
  }), [onToggleExpand, onUpdateNode, onContextMenu, onUpdateLibrary, onAddLibrary, onRemoveLibrary]);

  // ── Build React Flow data ──
  const rfData = useMemo(
    () => toReactFlowData(graphData, expandedSet, callbacks),
    [graphData, expandedSet, callbacks],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(rfData.nodes);
  const [edges, setEdges] = useEdgesState(rfData.edges);

  // Sync when graph or expand state changes (preserve dragged positions)
  useEffect(() => {
    const { nodes: newNodes, edges: newEdges } = toReactFlowData(graphData, expandedSet, callbacks);
    setNodes(prev => {
      const posMap = new Map(prev.map(n => [n.id, n.position]));
      return newNodes.map(n => ({ ...n, position: posMap.get(n.id) ?? n.position }));
    });
    setEdges(newEdges);
  }, [graphData, expandedSet, callbacks, setNodes, setEdges]);

  // Selection
  const onNodeClick = useCallback((_: React.MouseEvent, node: RFNode) => {
    const nd = graphData.nodes.find(n => n.id === node.id) ?? null;
    setSelectedNode(nd);
    setHighlightLines(nd?.errorLines);
  }, [graphData]);

  const onPaneClick = useCallback(() => {
    setSelectedNode(null);
    setHighlightLines(undefined);
    setCtxMenu(null);
  }, []);

  const expandAll = useCallback(() => {
    setExpandedSet(new Set(graphData.nodes.filter(n => n.bodyLines && n.bodyLines.length > 0).map(n => n.id)));
  }, [graphData]);

  const collapseAll = useCallback(() => setExpandedSet(new Set()), []);

  return (
    <div className="app-root">
      {/* Header bar */}
      <div className="header-bar">
        <div className="header-title">{graphData.name} [{graphData.language}]</div>
        <div className="header-controls">
          <button className="btn" onClick={() => fitView({ padding: 0.15, duration: 300 })}>Fit All</button>
          <button className="btn btn-sec" onClick={expandAll}>Expand All</button>
          <button className="btn btn-sec" onClick={collapseAll}>Collapse All</button>
          <button className="btn btn-sec" onClick={() => setShowCode(v => !v)}>
            {showCode ? 'Hide Code' : 'Show Code'}
          </button>
        </div>
        <div className="header-status">
          {graphData.nodes.length} nodes, {graphData.edges.length} edges
          {graphData.combinedInclude ? ` + ${graphData.combinedInclude.libraries.length} includes` : ''}
        </div>
      </div>

      {/* Main area */}
      <div className="main-area">
        <div className="graph-panel">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onNodeClick={onNodeClick}
            onPaneClick={onPaneClick}
            nodeTypes={nodeTypes}
            fitView
            minZoom={0.1}
            maxZoom={3}
            nodesConnectable={false}
            edgesFocusable={false}
            edgesReconnectable={false}
            defaultEdgeOptions={{ type: 'smoothstep' }}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#444" gap={20} size={1} />
            <Controls position="bottom-right" />
            <MiniMap
              nodeColor={n => {
                if (n.type === 'includeNode') return '#9B59B6';
                const d = n.data as unknown as ViewerNode | undefined;
                return d?.color ?? '#4A90D9';
              }}
              maskColor="rgba(30,30,30,0.85)"
              bgColor="#252526"
              style={{ border: '1px solid #3c3c3c', borderRadius: 4 }}
            />
            <Panel position="bottom-left">
              <DetailPanel node={selectedNode} />
            </Panel>
          </ReactFlow>

          {/* Context menu (portal-style, positioned fixed) */}
          {ctxMenu && (
            <ContextMenu
              state={ctxMenu}
              graph={graphData}
              onClose={() => setCtxMenu(null)}
              onUpdateNode={onUpdateNode}
              onToggleExpand={onToggleExpand}
              expandedSet={expandedSet}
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

export default function App() {
  const [graph, setGraph] = useState<ViewerGraph | null>(window.GRAPH_DATA ?? null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (graph) return;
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
    <ReactFlowProvider>
      <FlowInner initialGraph={graph} />
    </ReactFlowProvider>
  );
}
