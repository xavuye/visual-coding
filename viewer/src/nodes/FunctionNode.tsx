// ============================================================================
// FunctionNode — editable custom React Flow node
// ============================================================================

import { useState, useRef, useEffect } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { ViewerNode, ViewerPin } from '../types';
import { displayCategory } from '../reconstruct';

const COLORS = {
  orange: '#E67E22',
  orangeBg: '#FEF5EC',
  red: '#C0392B',
  redBg: '#FDEDEC',
  grey: '#555555',
  codeBg: '#F8F8F8',
  expandText: '#777',
  callDot: '#1A5276',
};

// ── EditableText — click-to-edit inline field ─────────────────────────

function EditableText({ value, onCommit, style, placeholder }: {
  value: string;
  onCommit: (v: string) => void;
  style?: React.CSSProperties;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => { if (editing) ref.current?.select(); }, [editing]);
  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);

  if (!editing) {
    return (
      <span
        className="editable-text nodrag nopan"
        style={{ cursor: 'text', ...style }}
        onClick={e => { e.stopPropagation(); setEditing(true); setDraft(value); }}
        title="Click to edit"
      >
        {value || placeholder || '\u00A0'}
      </span>
    );
  }

  return (
    <input
      ref={ref}
      className="editable-input nodrag nopan"
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => { onCommit(draft); setEditing(false); }}
      onKeyDown={e => {
        if (e.key === 'Enter') { onCommit(draft); setEditing(false); }
        if (e.key === 'Escape') { onCommit(draft); setEditing(false); }
        e.stopPropagation();
      }}
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      style={style}
      autoFocus
    />
  );
}

// ── EditableComment — supports multi-line (Enter creates newline) ─────

function EditableComment({ value, onCommit, style }: {
  value: string;
  onCommit: (v: string) => void;
  style?: React.CSSProperties;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (editing && ref.current) { ref.current.focus(); ref.current.selectionStart = ref.current.selectionEnd = ref.current.value.length; } }, [editing]);
  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);

  const commit = () => {
    // If multi-line but only empty lines after first, collapse to single line
    const lines = draft.split('\n');
    const trimmed = lines.length > 1 && lines.slice(1).every(l => l.trim() === '')
      ? lines[0]
      : draft;
    onCommit(trimmed);
    setEditing(false);
  };

  const isMultiLine = value.includes('\n');

  if (!editing) {
    return (
      <div
        className="editable-text nodrag nopan"
        style={{ cursor: 'text', whiteSpace: 'pre-wrap', ...style }}
        onClick={e => { e.stopPropagation(); setEditing(true); setDraft(value); }}
        title="Click to edit"
      >
        {isMultiLine ? (
          <>
            {'/*'}<br />
            {value.split('\n').map((line, i) => (
              <span key={i}>{'    '}{line}<br /></span>
            ))}
            {'*/'}
          </>
        ) : (
          <>{'// '}{value || '\u00A0'}</>
        )}
      </div>
    );
  }

  const draftLines = draft.split('\n');
  const rows = Math.max(draftLines.length, 1);

  return (
    <textarea
      ref={ref}
      className="editable-input nodrag nopan nowheel"
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Escape') { commit(); }
        e.stopPropagation();
      }}
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      rows={rows}
      style={{
        ...style,
        resize: 'none',
        width: '100%',
        fontFamily: 'Consolas, monospace',
        boxSizing: 'border-box',
        border: 'none',
        outline: 'none',
        background: 'transparent',
        padding: 0,
      }}
    />
  );
}

// ── ArgRow — single editable argument ─────────────────────────────────

function ArgRow({ pin, onUpdate, onRemove }: {
  pin: ViewerPin;
  onUpdate: (name: string, type: string) => void;
  onRemove: () => void;
}) {
  const isEmpty = pin.name === '' && pin.typeLabel === '';
  const [editing, setEditing] = useState(isEmpty);
  const [draftName, setDraftName] = useState(pin.name);
  const [draftType, setDraftType] = useState(pin.typeLabel);
  const nameRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (editing) nameRef.current?.focus(); }, [editing]);

  const commit = () => {
    const name = draftName.trim();
    const type = draftType.trim();
    if (!name && !type) {
      onRemove();
    } else {
      onUpdate(name || 'arg', type || 'auto');
    }
    setEditing(false);
  };

  // Use onBlur on the container — only commit when focus leaves both inputs
  const handleContainerBlur = (e: React.FocusEvent) => {
    if (containerRef.current?.contains(e.relatedTarget as Node)) return;
    commit();
  };

  if (!editing) {
    return (
      <div
        className="editable-text nodrag nopan"
        style={{ fontSize: 10, color: 'var(--vs-node-subtle, #2F3E4E)', cursor: 'text', position: 'relative' }}
        onClick={e => { e.stopPropagation(); setEditing(true); setDraftName(pin.name); setDraftType(pin.typeLabel); }}
      >
        {pin.name}: {pin.typeLabel}
        <Handle type="target" position={Position.Left} id={`pin-${pin.id}`}
          isConnectable={false}
          style={{ background: '#555', width: 6, height: 6, left: -12 }} />
      </div>
    );
  }

  return (
    <div ref={containerRef} className="nodrag nopan" onBlur={handleContainerBlur}
      style={{ display: 'flex', gap: 2, fontSize: 10, position: 'relative' }}>
      <input ref={nameRef} className="editable-input nodrag nopan" value={draftName}
        onChange={e => setDraftName(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { commit(); } e.stopPropagation(); }}
        onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}
        placeholder="name" style={{ width: 44 }} />
      <span style={{ lineHeight: '20px' }}>:</span>
      <input className="editable-input nodrag nopan" value={draftType}
        onChange={e => setDraftType(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { commit(); } e.stopPropagation(); }}
        onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}
        placeholder="type" style={{ width: 44 }} />
      <Handle type="target" position={Position.Left} id={`pin-${pin.id}`}
        isConnectable={false}
        style={{ background: '#555', width: 6, height: 6, left: -12 }} />
    </div>
  );
}

// ── FunctionNode main component ───────────────────────────────────────

export interface FunctionNodeData extends ViewerNode {
  expanded?: boolean;
  fullView?: boolean;
  activeCalls?: string[];
  onToggleExpand?: (id: string) => void;
  onToggleFullView?: (id: string) => void;
  onUpdateNode?: (id: string, patch: Partial<ViewerNode>) => void;
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
  onCategoryClick?: (e: React.MouseEvent, id: string) => void;
  onReorder?: (id: string) => void;
}

function FunctionNode({ data }: { data: FunctionNodeData }) {
  const [hovered, setHovered] = useState(false);
  const [editingCode, setEditingCode] = useState(false);
  const [codeDraft, setCodeDraft] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const n = data;
  const expanded = n.expanded ?? false;

  const inputExec = n.inputs.filter(p => p.kind === 'exec');
  const inputData = n.inputs.filter(p => p.kind === 'data');
  const outputExec = n.outputs.filter(p => p.kind === 'exec');
  const outputData = n.outputs.filter(p => p.kind === 'data');
  const fullView = n.fullView ?? false;

  // Map calledFuncName → first matching bodyLine index (only for real targets)
  const activeCalls = n.activeCalls ?? [];
  const callLineMap = new Map<string, number>();
  if (activeCalls.length > 0 && n.bodyLines) {
    for (const fn of activeCalls) {
      const idx = n.bodyLines.findIndex(l =>
        l.includes(fn + '(') || l.includes(fn + ' ('));
      if (idx >= 0) callLineMap.set(fn, idx);
    }
  }
  const hasCallEdges = activeCalls.length > 0;

  // ── helpers ──
  const update = (patch: Partial<ViewerNode>) => n.onUpdateNode?.(n.id, patch);

  // Ensure bodyLines always has a trailing empty line for editing
  const displayLines = (() => {
    const lines = n.bodyLines ?? [];
    if (lines.length === 0) return [''];
    if (lines[lines.length - 1] !== '') return [...lines, ''];
    return lines;
  })();

  const startEditing = () => {
    setCodeDraft(displayLines.join('\n'));
    setEditingCode(true);
  };

  const commitCode = () => {
    const newLines = codeDraft.split('\n');
    while (newLines.length > 1 && newLines[newLines.length - 1].trim() === '') {
      newLines.pop();
    }
    if (newLines.length === 1 && newLines[0].trim() === '') {
      update({ bodyLines: [] });
    } else {
      update({ bodyLines: newLines });
    }
    setEditingCode(false);
  };

  useEffect(() => {
    if (editingCode && textareaRef.current) {
      const ta = textareaRef.current;
      ta.focus();
      ta.selectionStart = ta.selectionEnd = ta.value.length;
    }
  }, [editingCode]);

  const updateInputPin = (idx: number, name: string, typeLabel: string) => {
    const dataPins = n.inputs.filter(p => p.kind === 'data');
    if (idx < dataPins.length) {
      const pin = dataPins[idx];
      const newInputs = n.inputs.map(p => p.id === pin.id ? { ...p, name, typeLabel } : p);
      update({ inputs: newInputs });
    }
  };

  const removeInputPin = (idx: number) => {
    const dataPins = n.inputs.filter(p => p.kind === 'data');
    if (idx < dataPins.length) {
      update({ inputs: n.inputs.filter(p => p.id !== dataPins[idx].id) });
    }
  };

  const addInputPin = () => {
    const maxId = Math.max(0, ...n.inputs.map(p => p.id), ...n.outputs.map(p => p.id));
    const newPin: ViewerPin = { id: maxId + 1, name: '', direction: 'input', kind: 'data', typeLabel: '' };
    update({ inputs: [...n.inputs, newPin] });
  };

  const borderStyle = n.borderStyle === 'dashed' ? 'dashed' : 'solid';
  const borderWidth = n.borderStyle === 'bold' ? 3 : 2;

  return (
    <div
      className="fn-node"
      style={{
        border: `${borderWidth}px ${borderStyle} ${n.color}`,
        background: n.fill,
        color: 'var(--vs-node-text, #1F2937)',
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
      onContextMenu={e => { e.preventDefault(); e.stopPropagation(); n.onContextMenu?.(e, n.id); }}
      onDoubleClick={e => {
        // Don't toggle expand when editing text inputs/textareas
        const tag = (e.target as HTMLElement).tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea') return;
        // Don't toggle if clicking on editable elements that are being edited
        if ((e.target as HTMLElement).closest('.editable-input')) return;
        e.stopPropagation();
        n.onToggleExpand?.(n.id);
      }}
    >
      {/* ── Order badge (half-pill above node) ── */}
      {n.order != null && (
        <div
          className="nodrag nopan"
          onClick={e => { e.stopPropagation(); n.onReorder?.(n.id); }}
          title={`Order #${n.order} — click to reorder`}
          style={{
            position: 'absolute',
            top: -14,
            left: '50%',
            transform: 'translateX(-50%)',
            background: n.color,
            color: '#fff',
            fontSize: 9,
            fontWeight: 700,
            padding: '1px 8px',
            borderRadius: '6px 6px 0 0',
            cursor: 'pointer',
            lineHeight: '13px',
            zIndex: 5,
            userSelect: 'none',
          }}
        >
          {n.order}
        </div>
      )}

      {/* Invisible callin handle — target for incoming call edges */}
      <Handle type="target" position={Position.Left} id="callin"
        isConnectable={false}
        style={{ opacity: 0, width: 1, height: 1, border: 'none', left: -1 }} />

      {/* ── Comment bar (orange, editable) ── */}
      {n.comment != null && (
        <div style={{
          background: COLORS.orangeBg, color: COLORS.orange,
          padding: '4px 10px', fontSize: 10,
          borderBottom: `1px solid ${n.color}`,
          borderRadius: '4px 4px 0 0',
        }}>
          <EditableComment
            value={n.comment}
            onCommit={v => update({ comment: v || undefined })}
            style={{ color: COLORS.orange, fontSize: 10 }}
          />
        </div>
      )}

      {/* ── Main 3-column layout ── */}
      <div style={{ display: 'flex', gap: 0 }}>
        {/* Input column — hidden for empty/custom nodes */}
        {(inputExec.length > 0 || inputData.length > 0 || n.label.trim()) && (
        <div style={{
          borderRight: (inputExec.length > 0 || inputData.length > 0) ? `1px solid ${n.color}22` : undefined,
          padding: '8px 10px',
          display: 'flex', flexDirection: 'column', gap: 4,
          minWidth: 70,
        }}>
          {inputExec.length > 0 && (
            <div style={{ fontWeight: 700, fontSize: 10, position: 'relative', color: 'var(--vs-node-subtle, #2F3E4E)' }}>
              ARGUMENTS
              <Handle type="target" position={Position.Left} id={`pin-${inputExec[0].id}`}
                isConnectable={false}
                style={{ background: '#2E86C1', width: 8, height: 8, left: -14 }} />
            </div>
          )}
          {inputData.map((p, i) => (
            <ArgRow key={p.id} pin={p}
              onUpdate={(name, type) => updateInputPin(i, name, type)}
              onRemove={() => removeInputPin(i)} />
          ))}
          {n.label.trim() && (
          <div
            className="add-btn nodrag nopan"
            onClick={e => { e.stopPropagation(); addInputPin(); }}
            title="Add argument"
          >+ arg</div>
          )}
        </div>
        )}

        {/* Center — category + editable name */}
        <div style={{
          flex: 1, padding: '8px 12px', textAlign: 'center',
          display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 2,
        }}>
          <div
            className="nodrag nopan"
            style={{ fontWeight: 700, fontSize: 10, color: 'var(--vs-node-subtle, #2F3E4E)', letterSpacing: 0.5, cursor: 'pointer' }}
            onClick={e => { e.stopPropagation(); n.onCategoryClick?.(e, n.id); }}
            title="Click to change category"
          >
            {displayCategory(n)}
          </div>
          <div style={{ fontWeight: 600, fontSize: 12 }}>
            <EditableText
              value={n.label}
              onCommit={v => update({ label: v || n.label })}
              style={{ fontWeight: 600, fontSize: 12 }}
            />
          </div>
          {n.isEntry && (
            <div style={{ fontSize: 9, fontStyle: 'italic', color: 'var(--vs-node-muted, #4B5563)' }}>[entry point]</div>
          )}
          {n.isDeadCode && (
            <div style={{ fontSize: 9, fontStyle: 'italic', color: 'var(--vs-node-muted, #4B5563)' }}>[DEAD CODE]</div>
          )}
        </div>

        {/* Output column — editable return (hidden for void functions) */}
        {outputData.length > 0 && (
          <div style={{
            borderLeft: `1px solid ${n.color}22`,
            padding: '8px 10px',
            display: 'flex', flexDirection: 'column', gap: 4,
            minWidth: 60, alignItems: 'flex-end',
          }}>
            {outputExec.length > 0 && (
              <div style={{ fontWeight: 700, fontSize: 10, position: 'relative', color: 'var(--vs-node-subtle, #2F3E4E)' }}>
                RETURN
                <Handle type="source" position={Position.Right} id={`pin-${outputExec[0].id}`}
                  isConnectable={false}
                  style={{ background: '#2E86C1', width: 8, height: 8, right: -14 }} />
              </div>
            )}
            {outputData.map(p => (
              <div key={p.id} style={{ fontSize: 10, color: 'var(--vs-node-subtle, #2F3E4E)', position: 'relative' }}>
                <EditableText
                  value={n.returnExpr ? `${n.returnExpr}: ${p.typeLabel}` : p.typeLabel}
                  onCommit={v => {
                    const ci = v.lastIndexOf(':');
                    if (ci > 0) {
                      const expr = v.slice(0, ci).trim();
                      const type = v.slice(ci + 1).trim();
                      const newOut = n.outputs.map(o => o.id === p.id ? { ...o, typeLabel: type || o.typeLabel } : o);
                      update({ returnExpr: expr, outputs: newOut });
                    } else {
                      update({ returnExpr: v.trim() });
                    }
                  }}
                  style={{ fontSize: 10, color: 'var(--vs-node-subtle, #2F3E4E)' }}
                />
                <Handle type="source" position={Position.Right} id={`pin-${p.id}`}
                  isConnectable={false}
                  style={{ background: '#555', width: 6, height: 6, right: -12 }} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Return comment (above expand, below main layout) ── */}
      {n.returnComment != null && (
        <div style={{
          background: '#EDF7ED', color: '#2E7D32',
          padding: '3px 10px', fontSize: 10,
          borderTop: `1px solid ${n.color}22`,
          fontStyle: 'italic',
        }}>
          <EditableComment
            value={n.returnComment}
            onCommit={v => update({ returnComment: v || undefined })}
            style={{ color: '#2E7D32', fontSize: 10, fontStyle: 'italic' }}
          />
        </div>
      )}

      {/* ── Expanded body (unified code editor + call handles) ── */}
      {expanded && (
        <div className="nowheel nodrag nopan" style={{
          borderTop: `1px solid ${n.color}33`,
          background: COLORS.codeBg,
          padding: '6px 10px',
          fontSize: 9, lineHeight: 1.5, color: 'var(--vs-node-subtle, #2F3E4E)',
          ...(fullView ? {} : { maxHeight: 200, overflow: 'auto' }),
        }}>
          {editingCode ? (() => {
            const draftLines = codeDraft.split('\n');
            const lineCount = Math.max(draftLines.length, 3);
            const maxLen = Math.max(...draftLines.map(l => l.length), 20);
            // Consolas 9px ≈ 5.4px per char; add padding
            const computedW = maxLen * 5.4 + 10;
            return (
            <textarea
              ref={textareaRef}
              className="code-textarea nodrag nopan nowheel"
              rows={lineCount}
              value={codeDraft}
              onChange={e => setCodeDraft(e.target.value)}
              onBlur={commitCode}
              onKeyDown={e => {
                if (e.key === 'Escape') { commitCode(); return; }
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const ta = e.currentTarget;
                  const start = ta.selectionStart;
                  const end = ta.selectionEnd;
                  setCodeDraft(codeDraft.slice(0, start) + '    ' + codeDraft.slice(end));
                  requestAnimationFrame(() => { ta.selectionStart = ta.selectionEnd = start + 4; });
                }
                e.stopPropagation();
              }}
              onClick={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              style={{
                height: lineCount * 13.5,
                minWidth: computedW,
              }}
            />
            );
          })()
           : displayLines.length <= 1 && displayLines[0] === '' ? (
            <div
              style={{ color: 'var(--vs-node-muted, #4B5563)', fontStyle: 'italic', cursor: 'text', padding: '2px 0' }}
              onClick={e => { e.stopPropagation(); startEditing(); }}
            >
              {'// Click to add code...'}
            </div>
          ) : (
            <div onClick={e => { e.stopPropagation(); startEditing(); }} style={{ cursor: 'text' }}>
              {displayLines.map((line, i) => {
                const callsHere = [...callLineMap.entries()]
                  .filter(([, idx]) => idx === i)
                  .map(([fn]) => fn);
                const isErr = n.status === 'error' && n.errorLines;
                return (
                  <div key={i} style={{ position: 'relative', whiteSpace: 'pre', display: 'flex', alignItems: 'center', minHeight: 13.5 }}>
                    {callsHere.length > 0 && (
                      <span className="call-dot" title={`calls ${callsHere.join(', ')}`} />
                    )}
                    <span style={{
                      whiteSpace: 'pre', fontSize: 9, flex: 1,
                      ...(isErr ? { color: COLORS.red, textDecoration: 'underline' } : {}),
                    }}>
                      {line || '\u00A0'}
                    </span>
                    {callsHere.map(fn => (
                      <Handle key={fn} type="source" position={Position.Left} id={`callout-${fn}`}
                        isConnectable={false}
                        style={{ background: COLORS.callDot, width: 6, height: 6, left: -8 }} />
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── EXPAND / COLLAPSE toggle + fallback call handle ── */}
      <div
        style={{
          textAlign: 'center', padding: '3px 0', fontSize: 9,
          color: COLORS.expandText, cursor: 'pointer', textDecoration: 'underline',
          borderTop: `1px solid ${n.color}22`, userSelect: 'none',
          position: 'relative',
        }}
        onClick={e => { e.stopPropagation(); n.onToggleExpand?.(n.id); }}
      >
        {expanded ? '[COLLAPSE]' : '[EXPAND]'}
        {expanded && (
          <span
            style={{ marginLeft: 10, cursor: 'pointer', textDecoration: 'underline' }}
            onClick={e => { e.stopPropagation(); n.onToggleFullView?.(n.id); }}
          >
            {fullView ? '[COMPACT]' : '[FULL VIEW]'}
          </span>
        )}
        {/* Fallback handle for call edges (collapsed, editing, or no line match) */}
        {hasCallEdges && (
          <Handle type="source" position={Position.Left} id="callout-fallback"
            isConnectable={false}
            style={{ background: COLORS.callDot, width: 6, height: 6, left: -8, opacity: (expanded && !editingCode) ? 0 : 1 }} />
        )}
      </div>

      {/* ── Error bar ── */}
      {n.status === 'error' && n.errorMessage && (
        <div style={{
          background: COLORS.redBg, color: COLORS.red,
          padding: '4px 10px', fontSize: 10,
          borderTop: `1px solid ${COLORS.red}33`,
          borderRadius: '0 0 4px 4px',
        }}>
          {n.errorMessage}
          {n.errorLines && ` (lines ${n.errorLines.start}-${n.errorLines.end})`}
        </div>
      )}

      {/* Default handles if no pins at all */}
      {inputExec.length === 0 && inputData.length === 0 && (
        <Handle type="target" position={Position.Top} isConnectable={false}
          style={{ background: '#999', width: 8, height: 4, borderRadius: 2 }} />
      )}
      {outputExec.length === 0 && outputData.length === 0 && (
        <Handle type="source" position={Position.Bottom} isConnectable={false}
          style={{ background: '#999', width: 8, height: 4, borderRadius: 2 }} />
      )}
    </div>
  );
}

export default FunctionNode;
