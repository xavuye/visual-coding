// ============================================================================
// FunctionNode — custom React Flow node matching Graphviz DOT style
// Handles: Function, Entry, Operator, IO, Control, Variable, Custom, Container
// ============================================================================

import { memo, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { ViewerNode, ViewerPin } from '../types.ts';

const COLORS = {
  orange: '#E67E22',
  orangeBg: '#FEF5EC',
  red: '#C0392B',
  redBg: '#FDEDEC',
  grey: '#555555',
  codeBg: '#F8F8F8',
  expandText: '#777',
};

interface Props {
  data: ViewerNode & { expanded?: boolean; onToggleExpand?: (id: string) => void };
}

function FunctionNode({ data }: Props) {
  const [hovered, setHovered] = useState(false);
  const n = data;
  const expanded = n.expanded ?? false;

  const inputExec = n.inputs.filter(p => p.kind === 'exec');
  const inputData = n.inputs.filter(p => p.kind === 'data');
  const outputExec = n.outputs.filter(p => p.kind === 'exec');
  const outputData = n.outputs.filter(p => p.kind === 'data');

  const borderStyle = n.borderStyle === 'dashed' ? 'dashed' : 'solid';
  const borderWidth = n.borderStyle === 'bold' ? 3 : 2;

  return (
    <div
      className="fn-node"
      style={{
        border: `${borderWidth}px ${borderStyle} ${n.color}`,
        background: n.fill,
        borderRadius: 6,
        minWidth: 180,
        fontFamily: 'Consolas, monospace',
        fontSize: 11,
        position: 'relative',
        boxShadow: hovered ? '0 4px 16px rgba(0,0,0,0.18)' : '0 2px 6px rgba(0,0,0,0.10)',
        transition: 'box-shadow 0.15s',
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Comment bar (orange) */}
      {n.comment && (
        <div style={{
          background: COLORS.orangeBg,
          color: COLORS.orange,
          padding: '4px 10px',
          fontSize: 10,
          borderBottom: `1px solid ${n.color}`,
          borderRadius: '4px 4px 0 0',
        }}>
          // {n.comment}
        </div>
      )}

      {/* Main content: inputs | center | outputs */}
      <div style={{ display: 'flex', gap: 0 }}>
        {/* Input column */}
        {(inputExec.length > 0 || inputData.length > 0) && (
          <div style={{
            borderRight: `1px solid ${n.color}22`,
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            minWidth: 70,
          }}>
            {inputExec.length > 0 && (
              <div style={{ fontWeight: 700, fontSize: 10, position: 'relative' }}>
                ARGUMENTS
                <Handle
                  type="target"
                  position={Position.Left}
                  id={`pin-${inputExec[0].id}`}
                  style={{ background: '#2E86C1', width: 8, height: 8, left: -14 }}
                />
              </div>
            )}
            {inputData.map(p => (
              <div key={p.id} style={{ fontSize: 10, color: '#444', position: 'relative' }}>
                {p.name}: {p.typeLabel}
                <Handle
                  type="target"
                  position={Position.Left}
                  id={`pin-${p.id}`}
                  style={{ background: '#555', width: 6, height: 6, left: -12 }}
                />
              </div>
            ))}
          </div>
        )}

        {/* Center: category + name */}
        <div style={{
          flex: 1,
          padding: '8px 12px',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 2,
        }}>
          <div style={{ fontWeight: 700, fontSize: 10, color: '#666', letterSpacing: 0.5 }}>
            {n.category}
          </div>
          <div style={{ fontWeight: 600, fontSize: 12 }}>
            {n.label}
          </div>
          {n.isEntry && (
            <div style={{ fontSize: 9, fontStyle: 'italic', color: '#888' }}>[entry point]</div>
          )}
          {n.isDeadCode && (
            <div style={{ fontSize: 9, fontStyle: 'italic', color: '#BDC3C7' }}>[DEAD CODE - never called]</div>
          )}
        </div>

        {/* Output column */}
        {(outputExec.length > 0 || outputData.length > 0) && (
          <div style={{
            borderLeft: `1px solid ${n.color}22`,
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            minWidth: 60,
            alignItems: 'flex-end',
          }}>
            {outputExec.length > 0 && (
              <div style={{ fontWeight: 700, fontSize: 10, position: 'relative' }}>
                RETURN
                <Handle
                  type="source"
                  position={Position.Right}
                  id={`pin-${outputExec[0].id}`}
                  style={{ background: '#2E86C1', width: 8, height: 8, right: -14 }}
                />
              </div>
            )}
            {outputData.map(p => (
              <div key={p.id} style={{ fontSize: 10, color: '#444', position: 'relative' }}>
                {n.returnExpr ? `${n.returnExpr}: ${p.typeLabel}` : p.typeLabel}
                <Handle
                  type="source"
                  position={Position.Right}
                  id={`pin-${p.id}`}
                  style={{ background: '#555', width: 6, height: 6, right: -12 }}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Expanded body code */}
      {expanded && n.bodyLines && n.bodyLines.length > 0 && (
        <div style={{
          borderTop: `1px solid ${n.color}33`,
          background: COLORS.codeBg,
          padding: '6px 10px',
          fontSize: 9,
          lineHeight: 1.5,
          whiteSpace: 'pre',
          color: '#444',
          maxHeight: 200,
          overflow: 'auto',
        }}>
          {n.bodyLines.map((line, i) => {
            const isError = n.status === 'error' && n.errorLines;
            return (
              <div key={i} style={isError ? { color: COLORS.red, textDecoration: 'underline' } : undefined}>
                {line}
              </div>
            );
          })}
        </div>
      )}

      {/* EXPAND / COLLAPSE toggle */}
      {n.bodyLines && n.bodyLines.length > 0 && (
        <div
          style={{
            textAlign: 'center',
            padding: '3px 0',
            fontSize: 9,
            color: COLORS.expandText,
            cursor: 'pointer',
            textDecoration: 'underline',
            borderTop: `1px solid ${n.color}22`,
            userSelect: 'none',
          }}
          onClick={(e) => {
            e.stopPropagation();
            n.onToggleExpand?.(n.id);
          }}
        >
          {expanded ? '[COLLAPSE]' : '[EXPAND]'}
        </div>
      )}

      {/* Error bar at bottom */}
      {n.status === 'error' && n.errorMessage && (
        <div style={{
          background: COLORS.redBg,
          color: COLORS.red,
          padding: '4px 10px',
          fontSize: 10,
          borderTop: `1px solid ${COLORS.red}33`,
          borderRadius: '0 0 4px 4px',
        }}>
          {n.errorMessage}
          {n.errorLines && ` (lines ${n.errorLines.start}-${n.errorLines.end})`}
        </div>
      )}

      {/* Default handles if no pins at all */}
      {inputExec.length === 0 && inputData.length === 0 && (
        <Handle type="target" position={Position.Top} style={{ background: '#999', width: 8, height: 4, borderRadius: 2 }} />
      )}
      {outputExec.length === 0 && outputData.length === 0 && (
        <Handle type="source" position={Position.Bottom} style={{ background: '#999', width: 8, height: 4, borderRadius: 2 }} />
      )}
    </div>
  );
}

export default memo(FunctionNode);
