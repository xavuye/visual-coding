// ============================================================================
// App — main React Flow viewer application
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

import type { ViewerGraph, ViewerNode } from './types.ts';
import FunctionNode from './nodes/FunctionNode.tsx';
import IncludeNode from './nodes/IncludeNode.tsx';
import { computeLayout } from './layout.ts';
import './styles.css';

// ── Node type registry ────────────────────────────────────────────────

const nodeTypes: NodeTypes = {
  functionNode: FunctionNode,
  includeNode: IncludeNode,
};

// ── Convert ViewerGraph → React Flow nodes + edges ────────────────────

function toReactFlowData(
  graph: ViewerGraph,
  expandedSet: Set<string>,
  onToggleExpand: (id: string) => void,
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
      data: { libraries: graph.combinedInclude.libraries },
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
        onToggleExpand,
      },
    });
  }

  // Edges
  for (const e of graph.edges) {
    const dash = e.style === 'dashed' ? '8 4' : e.style === 'dotted' ? '2 4' : undefined;
    edges.push({
      id: e.id,
      source: e.from,
      target: e.to,
      sourceHandle: e.fromPin != null ? `pin-${e.fromPin}` : undefined,
      targetHandle: e.toPin != null ? `pin-${e.toPin}` : undefined,
      label: e.label || undefined,
      style: {
        stroke: e.color,
        strokeWidth: e.width,
        strokeDasharray: dash,
      },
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

function CodePanel({ source, language, highlightLines }: {
  source?: string;
  language: string;
  highlightLines?: { start: number; end: number };
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (highlightLines && ref.current) {
      const el = ref.current.querySelector(`[data-line="${highlightLines.start}"]`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [highlightLines]);

  if (!source) {
    return <div className="code-panel-empty">No source code loaded.</div>;
  }

  const lines = source.split('\n');
  return (
    <div className="code-lines" ref={ref}>
      {lines.map((line, i) => {
        const num = i + 1;
        const isHL = highlightLines && num >= highlightLines.start && num <= highlightLines.end;
        return (
          <div key={num} data-line={num} className={`code-line ${isHL ? 'code-line-hl' : ''}`}>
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
      <div className="detail-row">
        <span className="detail-label">Category</span>
        <span>{node.category}</span>
      </div>
      <div className="detail-row">
        <span className="detail-label">Name</span>
        <span style={{ fontWeight: 600 }}>{node.label}</span>
      </div>
      <div className="detail-row">
        <span className="detail-label">Status</span>
        <span>{node.status}</span>
      </div>
      {node.comment && (
        <div className="detail-row">
          <span className="detail-label">Comment</span>
          <span style={{ color: '#E67E22' }}>{node.comment}</span>
        </div>
      )}
      {node.isDeadCode && (
        <div className="detail-row" style={{ color: '#BDC3C7' }}>Dead code - never called</div>
      )}
      {node.errorMessage && (
        <div className="detail-row">
          <span className="detail-label">Error</span>
          <span style={{ color: '#C0392B' }}>{node.errorMessage}</span>
        </div>
      )}
      {node.returnExpr && (
        <div className="detail-row">
          <span className="detail-label">Returns</span>
          <span>{node.returnExpr}</span>
        </div>
      )}
      {node.calls && node.calls.length > 0 && (
        <div className="detail-row">
          <span className="detail-label">Calls</span>
          <span>{node.calls.join(', ')}</span>
        </div>
      )}
      {node.inputs.filter(p => p.kind === 'data').length > 0 && (
        <div className="detail-row">
          <span className="detail-label">Inputs</span>
          <span>{node.inputs.filter(p => p.kind === 'data').map(p => `${p.name}: ${p.typeLabel}`).join(', ')}</span>
        </div>
      )}
    </div>
  );
}

// ── Inner component (needs ReactFlow context) ─────────────────────────

function FlowInner({ graph }: { graph: ViewerGraph }) {
  const [expandedSet, setExpandedSet] = useState<Set<string>>(new Set());
  const [selectedNode, setSelectedNode] = useState<ViewerNode | null>(null);
  const [highlightLines, setHighlightLines] = useState<{ start: number; end: number } | undefined>();
  const [showCode, setShowCode] = useState(true);
  const { fitView } = useReactFlow();

  const onToggleExpand = useCallback((id: string) => {
    setExpandedSet(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const { nodes: initialNodes, edges: initialEdges } = useMemo(
    () => toReactFlowData(graph, expandedSet, onToggleExpand),
    [graph, expandedSet, onToggleExpand],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // Sync when expandedSet changes (rebuild data but preserve user-dragged positions)
  useEffect(() => {
    const { nodes: newNodes, edges: newEdges } = toReactFlowData(graph, expandedSet, onToggleExpand);
    setNodes(prev => {
      // Preserve positions from user drags
      const posMap = new Map(prev.map(n => [n.id, n.position]));
      return newNodes.map(n => ({
        ...n,
        position: posMap.get(n.id) ?? n.position,
      }));
    });
    setEdges(newEdges);
  }, [expandedSet, graph, onToggleExpand, setNodes, setEdges]);

  const onNodeClick = useCallback((_: React.MouseEvent, node: RFNode) => {
    const nd = graph.nodes.find(n => n.id === node.id) ?? null;
    setSelectedNode(nd);
    if (nd?.errorLines) {
      setHighlightLines(nd.errorLines);
    } else {
      setHighlightLines(undefined);
    }
  }, [graph]);

  const onPaneClick = useCallback(() => {
    setSelectedNode(null);
    setHighlightLines(undefined);
  }, []);

  const expandAll = useCallback(() => {
    setExpandedSet(new Set(graph.nodes.filter(n => n.bodyLines && n.bodyLines.length > 0).map(n => n.id)));
  }, [graph]);

  const collapseAll = useCallback(() => {
    setExpandedSet(new Set());
  }, []);

  return (
    <div className="app-root">
      <div className="header-bar">
        <div className="header-title">{graph.name} [{graph.language}]</div>
        <div className="header-controls">
          <button className="btn" onClick={() => fitView({ padding: 0.15, duration: 300 })}>Fit All</button>
          <button className="btn btn-sec" onClick={expandAll}>Expand All</button>
          <button className="btn btn-sec" onClick={collapseAll}>Collapse All</button>
          <button className="btn btn-sec" onClick={() => setShowCode(v => !v)}>
            {showCode ? 'Hide Code' : 'Show Code'}
          </button>
        </div>
        <div className="header-status">
          {graph.nodes.length} nodes, {graph.edges.length} edges
          {graph.combinedInclude ? ` + ${graph.combinedInclude.libraries.length} includes` : ''}
        </div>
      </div>

      <div className="main-area">
        <div className="graph-panel">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={onNodeClick}
            onPaneClick={onPaneClick}
            nodeTypes={nodeTypes}
            fitView
            minZoom={0.1}
            maxZoom={3}
            defaultEdgeOptions={{ type: 'smoothstep' }}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#444" gap={20} size={1} />
            <Controls position="bottom-right" />
            <MiniMap
              nodeColor={(n) => {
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
        </div>

        {showCode && (
          <div className="code-panel">
            <div className="code-header">
              <span>Source Code</span>
              <span className="code-lang">{graph.language}</span>
            </div>
            <div className="code-scroll">
              <CodePanel source={graph.sourceCode} language={graph.language} highlightLines={highlightLines} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Top-level App (drag-drop JSON loading + ReactFlowProvider) ────────

declare global {
  interface Window {
    GRAPH_DATA?: ViewerGraph;
  }
}

export default function App() {
  const [graph, setGraph] = useState<ViewerGraph | null>(window.GRAPH_DATA ?? null);
  const [error, setError] = useState<string | null>(null);

  // Auto-fetch fallback
  useEffect(() => {
    if (graph) return;
    fetch('./demo-viewer.json')
      .then(r => { if (r.ok) return r.json(); throw new Error('not found'); })
      .then((data: ViewerGraph) => setGraph(data))
      .catch(() => setError('Drop a .json viewer file here to load a graph.'));
  }, [graph]);

  // Drag-drop handler
  useEffect(() => {
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result as string) as ViewerGraph;
          setGraph(data);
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
    return () => {
      document.removeEventListener('drop', onDrop);
      document.removeEventListener('dragover', onDragOver);
    };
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
      <FlowInner graph={graph} />
    </ReactFlowProvider>
  );
}
