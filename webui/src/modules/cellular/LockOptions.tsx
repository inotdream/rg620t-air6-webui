import React from 'react';
import { Checkbox } from '@douyinfe/semi-ui';
import { SegmentedControl } from '@/ui/widgets';
import type { LockKind } from './lockApply';

const LOCK_KIND_OPTIONS = [
  { value: 'cell' as const, label: '锁主小区（频点 + PCI）' },
  { value: 'arfcn' as const, label: '只锁频点' },
];

export default function LockOptions({ kind, onKind, apply, onApply, disabled, unlocking = false }: {
  kind?: LockKind; onKind?: (kind: LockKind) => void;
  apply: boolean; onApply: (apply: boolean) => void; disabled?: boolean; unlocking?: boolean;
}) {
  return (
    <div className="lock-options">
      {kind && onKind && (
        <SegmentedControl
          ariaLabel="锁定方式"
          value={kind}
          onChange={onKind}
          disabled={disabled}
          options={LOCK_KIND_OPTIONS}
        />
      )}
      <Checkbox checked={apply} disabled={disabled} onChange={(e) => onApply(!!e.target.checked)}>
        {unlocking ? '解除后立即重新驻留' : '立即重新驻留'}（射频重启，蜂窝连接会中断）
      </Checkbox>
    </div>
  );
}
