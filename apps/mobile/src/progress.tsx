import { useEffect, useState } from 'react';
import type { DeletionStatus } from '@meetmomo/momo-contract';
import { client, type Receipt } from './app.ts';
import { serviceName } from './receivers.tsx';
import { language, memory } from './text.ts';
import { Card, Words } from './ui.tsx';

// How far a deletion is. `complete` covers Momo's own copies only, so what outside services keep is named and never
// looks cleaned up (MOMO-US-408).
export function Progress({ receipt: { id, user, proof } }: { receipt: Receipt }) {
  const [result, setResult] = useState<DeletionStatus>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    const look = async () => {
      try {
        const next = await client.open<DeletionStatus>('POST', `/deletions/${id}/status`, { user, proof });
        if (gone) return;
        setResult(next);
        setFailed(false);
      } catch {
        if (!gone) setFailed(true);
      }
      if (!gone) timer = setTimeout(() => void look(), 4000);
    };
    void look();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [id, user, proof]);
  const retained = result?.retained ?? [];
  return (
    <Card>
      <Words kind="heading" accessibilityLiveRegion="polite">
        {!result?.complete ? memory.dataStopped : retained.length ? memory.retained.complete : memory.deletionComplete}
      </Words>
      {result?.stages.map(({ operation, state, overdue }) => (
        <Words key={operation}>
          {memory.stages[operation]} ·{' '}
          {operation === 'external' && retained.length
            ? memory.retained.stage
            : overdue
              ? memory.overdue
              : state === 'done'
                ? memory.verified
                : memory.pending}
        </Words>
      ))}
      {retained.length > 0 && (
        <Words>{memory.retained.note(retained.map(serviceName).join(language === 'en' ? ', ' : '、'))}</Words>
      )}
      {failed && <Words kind="danger">{memory.progressUnavailable}</Words>}
    </Card>
  );
}
