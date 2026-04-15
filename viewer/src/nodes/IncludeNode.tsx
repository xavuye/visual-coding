// ============================================================================
// IncludeNode — editable combined include block (purple)
// ============================================================================

import { memo, useState, useRef, useEffect } from 'react';
import { Handle, Position } from '@xyflow/react';

// ── Editable library row ──────────────────────────────────────────────

function LibRow({ value, comment, onCommit, onRemove, autoEdit, autoEditComment, onRightClick, onCommentCommit }: {
  value: string;
  comment?: string | null;
  onCommit: (v: string) => void;
  onRemove: () => void;
  autoEdit?: boolean;
  autoEditComment?: boolean;
  onRightClick?: (e: React.MouseEvent) => void;
  onCommentCommit?: (text: string | null) => void;
}) {
  const [editing, setEditing] = useState(autoEdit ?? false);
  const [draft, setDraft] = useState(value);
  const [editingComment, setEditingComment] = useState(false);
  const [commentDraft, setCommentDraft] = useState(comment ?? '');
  const ref = useRef<HTMLInputElement>(null);
  const commentRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (editing) ref.current?.select(); }, [editing]);
  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  useEffect(() => {
    if (editingComment && commentRef.current) {
      commentRef.current.focus();
      commentRef.current.setSelectionRange(commentRef.current.value.length, commentRef.current.value.length);
    }
  }, [editingComment]);

  // Trigger edit mode when autoEditComment changes to true
  useEffect(() => {
    if (autoEditComment) {
      setEditingComment(true);
      setCommentDraft(comment ?? '');
    }
  }, [autoEditComment, comment]);

  // Sync comment draft from prop (when not editing)
  useEffect(() => {
    if (!editingComment) setCommentDraft(comment ?? '');
  }, [comment, editingComment]);

  const commit = () => {
    const v = draft.trim();
    if (!v) { onRemove(); } else { onCommit(v); }
    setEditing(false);
  };

  const commitComment = () => {
    const v = commentDraft.trim();
    onCommentCommit?.(v || null);
    setEditingComment(false);
  };

  if (!editing) {
    return (
      <div
        className="editable-text nodrag nopan"
        style={{ color: 'var(--vs-node-subtle, #2F3E4E)', fontSize: 11, cursor: 'text', padding: '1px 0', display: 'flex', alignItems: 'center', gap: 4 }}
        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); onRightClick?.(e); }}
        title="Click to edit library, right-click for comment options"
      >
        <span onClick={e => { e.stopPropagation(); setEditing(true); setDraft(value); }}>
          {value || 'new...'}
        </span>
        {comment != null && !editingComment && (
          <span
            style={{ color: '#E67E22', fontSize: 10, fontStyle: 'italic', whiteSpace: 'nowrap', cursor: 'text' }}
            onClick={e => { e.stopPropagation(); setEditingComment(true); setCommentDraft(comment); }}
            title="Click to edit comment"
          >
            {'// ' + comment}
          </span>
        )}
        {editingComment && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 0 }} onClick={e => e.stopPropagation()}>
            <span style={{ color: '#E67E22', fontSize: 10, fontStyle: 'italic' }}>{'// '}</span>
            <input
              ref={commentRef}
              className="editable-input nodrag nopan"
              value={commentDraft}
              onChange={e => setCommentDraft(e.target.value)}
              onBlur={commitComment}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === 'Escape') commitComment();
                e.stopPropagation();
              }}
              onClick={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              style={{ width: 120, fontSize: 10, fontStyle: 'italic', color: '#E67E22', background: 'rgba(230,126,34,0.08)', border: '1px solid #E67E22', borderRadius: 3, padding: '1px 3px' }}
              autoFocus
            />
          </span>
        )}
      </div>
    );
  }

  return (
    <input ref={ref} className="editable-input nodrag nopan"
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === 'Escape') commit();
        e.stopPropagation();
      }}
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      style={{ width: '100%', textAlign: 'center' }}
      autoFocus
    />
  );
}

// ── IncludeNode ───────────────────────────────────────────────────────

interface Props {
  data: {
    libraries: string[];
    comments?: (string | null)[];
    themeColor?: string;
    themeFill?: string;
    editCommentIdx?: number | null;
    order?: number;
    onUpdateLibrary?: (idx: number, val: string) => void;
    onAddLibrary?: () => void;
    onRemoveLibrary?: (idx: number) => void;
    onUpdateLibComment?: (idx: number, comment: string | null) => void;
    onContextMenu?: (e: React.MouseEvent, id: string) => void;
    onLibContextMenu?: (e: React.MouseEvent, id: string, idx: number) => void;
    onReorderInclude?: () => void;
  };
  id: string;
}

function IncludeNode({ data, id }: Props) {
  const borderColor = data.themeColor ?? '#9B59B6';
  const fillColor = data.themeFill ?? '#F5EEF8';

  return (
    <div style={{
      border: `2px solid ${borderColor}`,
      background: fillColor,
      color: 'var(--vs-node-text, #1F2937)',
      borderRadius: 6,
      fontFamily: 'Consolas, monospace',
      fontSize: 11,
      minWidth: 140,
      boxShadow: '0 2px 6px rgba(0,0,0,0.10)',
      position: 'relative',
    }}
    onContextMenu={e => { e.preventDefault(); e.stopPropagation(); data.onContextMenu?.(e, id); }}
    >
      {/* ── Order badge ── */}
      {data.order != null && (
        <div
          className="nodrag nopan"
          onClick={e => { e.stopPropagation(); data.onReorderInclude?.(); }}
          title={`Order #${data.order} — click to reorder`}
          style={{
            position: 'absolute',
            top: -14,
            left: '50%',
            transform: 'translateX(-50%)',
            background: borderColor,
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
          {data.order}
        </div>
      )}
      <div style={{
        fontWeight: 700, fontSize: 10, textAlign: 'center',
        padding: '6px 12px 2px', color: borderColor, letterSpacing: 0.5,
      }}>
        INCLUDE
      </div>
      <div style={{ padding: '4px 12px 4px', textAlign: 'center' }}>
        {data.libraries.map((lib, i) => (
          <LibRow
            key={i}
            value={lib}
            comment={data.comments?.[i]}
            autoEdit={lib === ''}
            autoEditComment={data.editCommentIdx === i}
            onCommit={v => data.onUpdateLibrary?.(i, v)}
            onRemove={() => data.onRemoveLibrary?.(i)}
            onRightClick={e => data.onLibContextMenu?.(e, id, i)}
            onCommentCommit={text => data.onUpdateLibComment?.(i, text)}
          />
        ))}
        <div
          className="add-btn nodrag nopan"
          style={{ textAlign: 'center' }}
          onClick={e => { e.stopPropagation(); data.onAddLibrary?.(); }}
          title="Add library"
        >+ lib</div>
      </div>
      <Handle type="source" position={Position.Bottom} isConnectable={false}
        style={{ background: borderColor, width: 8, height: 4, borderRadius: 2 }} />
    </div>
  );
}

export default memo(IncludeNode);
