// ============================================================================
// IncludeNode — combined include block (purple, lists all libraries)
// ============================================================================

import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';

interface Props {
  data: { libraries: string[] };
}

function IncludeNode({ data }: Props) {
  return (
    <div style={{
      border: '2px solid #9B59B6',
      background: '#F5EEF8',
      borderRadius: 6,
      fontFamily: 'Consolas, monospace',
      fontSize: 11,
      minWidth: 140,
      boxShadow: '0 2px 6px rgba(0,0,0,0.10)',
    }}>
      <div style={{
        fontWeight: 700,
        fontSize: 10,
        textAlign: 'center',
        padding: '6px 12px 2px',
        color: '#7D3C98',
        letterSpacing: 0.5,
      }}>
        INCLUDE
      </div>
      <div style={{ padding: '4px 12px 8px', textAlign: 'center' }}>
        {data.libraries.map((lib, i) => (
          <div key={i} style={{ color: '#555', fontSize: 11 }}>{lib}</div>
        ))}
      </div>
      <Handle type="source" position={Position.Bottom} style={{ background: '#9B59B6', width: 8, height: 4, borderRadius: 2 }} />
    </div>
  );
}

export default memo(IncludeNode);
