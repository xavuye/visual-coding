// ============================================================================
// CategoryDropdown — structured category selection menu
// ============================================================================

import type { ViewerNode } from './types';

// ── Category option definitions ───────────────────────────────────────

interface CategoryGroup {
  group: string;
  items: { label: string; value: string }[];
}

export const CATEGORY_GROUPS: CategoryGroup[] = [
  {
    group: 'Functions',
    items: [
      { label: 'void', value: 'func-void' },
      { label: 'int', value: 'func-int' },
      { label: 'float', value: 'func-float' },
      { label: 'double', value: 'func-double' },
      { label: 'bool', value: 'func-bool' },
      { label: 'char', value: 'func-char' },
    ],
  },
  {
    group: 'Data Types',
    items: [
      { label: 'class', value: 'data-class' },
      { label: 'struct', value: 'data-struct' },
      { label: 'union', value: 'data-union' },
      { label: 'enum', value: 'data-enum' },
    ],
  },
  {
    group: 'Organization',
    items: [
      { label: 'namespace', value: 'org-namespace' },
    ],
  },
  {
    group: 'Flow Control',
    items: [
      { label: 'if', value: 'flow-if' },
      { label: 'else', value: 'flow-else' },
      { label: 'for', value: 'flow-for' },
      { label: 'while', value: 'flow-while' },
      { label: 'switch', value: 'flow-switch' },
      { label: 'try/catch', value: 'flow-try' },
    ],
  },
];

// ── Determine current selection from node data ────────────────────────

export function currentSelection(node: ViewerNode): string {
  const cat = node.category.toUpperCase();
  if (cat === 'FUNCTION' || cat === 'ENTRY') {
    const od = node.outputs.find(p => p.kind === 'data');
    const rt = od?.typeLabel || 'void';
    const known = ['void', 'int', 'float', 'double', 'bool', 'char'];
    return `func-${known.includes(rt) ? rt : 'int'}`;
  }
  if (cat === 'CLASS') return 'data-class';
  if (cat === 'STRUCT') return 'data-struct';
  if (cat === 'UNION') return 'data-union';
  if (cat === 'ENUM') return 'data-enum';
  if (cat === 'NAMESPACE') return 'org-namespace';
  if (cat === 'CONTAINER') {
    const ct = ((node.metadata?.containerType as string) || 'class').toLowerCase();
    if (['class', 'struct', 'union', 'enum'].includes(ct)) return `data-${ct}`;
    if (ct === 'namespace') return 'org-namespace';
    return 'data-class';
  }
  // Flow control
  if (['IF', 'ELSE', 'FOR', 'WHILE', 'SWITCH'].includes(cat)) return `flow-${cat.toLowerCase()}`;
  if (cat === 'TRY/CATCH' || cat === 'TRY') return 'flow-try';
  if (cat === 'CONTROL') {
    const ct = ((node.metadata?.controlType as string) || 'if').toLowerCase();
    return `flow-${ct}`;
  }
  // Default to function
  return 'func-void';
}

// ── Check if switching will lose data ─────────────────────────────────

export function checkDataLoss(node: ViewerNode, selection: string): { args: boolean; ret: boolean } {
  const hasArgs = node.inputs.some(p => p.kind === 'data' && p.name.trim() !== '');
  const hasReturn = node.outputs.some(p => p.kind === 'data') || (node.returnExpr != null && node.returnExpr !== '');
  const isFunc = selection.startsWith('func-');
  return { args: hasArgs && !isFunc, ret: hasReturn && !isFunc };
}

// ── Apply category change to a node ───────────────────────────────────

export function applyCategoryChange(node: ViewerNode, selection: string): ViewerNode {
  const n = { ...node, metadata: { ...node.metadata } };

  if (selection.startsWith('func-')) {
    const returnType = selection.split('-')[1];
    n.category = 'FUNCTION';
    n.color = '#4A90D9';
    n.fill = '#EAF4FB';
    n.borderStyle = 'solid';
    delete n.metadata.containerType;
    delete n.metadata.controlType;

    // Ensure exec pins
    if (!n.inputs.some(p => p.kind === 'exec')) {
      const mid = nextPinId(n);
      n.inputs = [{ id: mid, name: 'exec', direction: 'input', kind: 'exec', typeLabel: 'exec' }, ...n.inputs];
    }
    if (!n.outputs.some(p => p.kind === 'exec')) {
      const mid = nextPinId(n);
      n.outputs = [{ id: mid, name: 'then', direction: 'output', kind: 'exec', typeLabel: 'exec' }, ...n.outputs];
    }

    if (returnType === 'void') {
      n.outputs = n.outputs.filter(p => p.kind !== 'data');
      n.returnExpr = undefined;
    } else {
      const existing = n.outputs.filter(p => p.kind === 'data');
      if (existing.length > 0) {
        n.outputs = n.outputs.map(p => p.kind === 'data' ? { ...p, typeLabel: returnType } : p);
      } else {
        const mid = nextPinId(n);
        n.outputs = [...n.outputs, { id: mid, name: 'return', direction: 'output' as const, kind: 'data' as const, typeLabel: returnType }];
      }
    }
  } else if (selection.startsWith('data-')) {
    const keyword = selection.split('-')[1];
    n.category = keyword.toUpperCase();
    n.inputs = [];
    n.outputs = [];
    n.returnExpr = undefined;
    n.calls = [];
    n.metadata.containerType = keyword;
    delete n.metadata.controlType;
    n.color = '#7F8C8D';
    n.fill = '#F0F0F0';
    n.borderStyle = 'solid';
  } else if (selection === 'org-namespace') {
    n.category = 'NAMESPACE';
    n.inputs = [];
    n.outputs = [];
    n.returnExpr = undefined;
    n.calls = [];
    n.metadata.containerType = 'namespace';
    delete n.metadata.controlType;
    n.color = '#27AE60';
    n.fill = '#EAFAF1';
    n.borderStyle = 'solid';
  } else if (selection.startsWith('flow-')) {
    const keyword = selection.split('-')[1];
    n.category = keyword === 'try' ? 'TRY/CATCH' : keyword.toUpperCase();
    n.inputs = [];
    n.outputs = [];
    n.returnExpr = undefined;
    n.calls = [];
    n.metadata.controlType = keyword;
    delete n.metadata.containerType;
    n.color = '#F39C12';
    n.fill = '#FEF5E7';
    n.borderStyle = 'solid';
  }

  return n;
}

function nextPinId(n: ViewerNode): number {
  return Math.max(0, ...n.inputs.map(p => p.id), ...n.outputs.map(p => p.id)) + 1;
}

// ── CategoryDropdown component ────────────────────────────────────────

interface Props {
  x: number;
  y: number;
  node: ViewerNode;
  onSelect: (selection: string) => void;
  onClose: () => void;
}

export default function CategoryDropdown({ x, y, node, onSelect, onClose }: Props) {
  const current = currentSelection(node);

  return (
    <>
      <div className="ctx-backdrop" onClick={onClose} />
      <div className="cat-dropdown" style={{ left: x, top: y }}>
        {CATEGORY_GROUPS.map(group => (
          <div key={group.group} className="cat-group">
            <div className="cat-group-label">{group.group}</div>
            {group.items.map(item => (
              <div
                key={item.value}
                className={`cat-item${item.value === current ? ' cat-item-active' : ''}`}
                onClick={() => onSelect(item.value)}
              >
                {item.label}
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
