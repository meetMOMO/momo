import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Transaction } from './index.js';
import { memoryList } from './memory.js';
import { localDate } from '@meetmomo/momo-core';

// A companion's memory copy (for example a Letta memory block) is a rebuildable projection of rows that
// PostgreSQL currently authorizes. Only confirmed values enter it, each with its source turn and version.
// A copy is usable only while its version equals the current projection. Any consent change, deletion,
// withdrawal or later confirmation produces a different version, so an old copy is refused, not patched.
export type ProjectionEntry = {
  kind: 'fact' | 'event' | 'habit';
  key: string;
  value: string;
  source: string;
  sourceNo: number;
};
export type Projection = {
  user: string;
  version: string;
  dataVersion: number;
  consentVersion: number;
  entries: ProjectionEntry[];
};
type Account = {
  user_id: string;
  memory: boolean;
  memory_version: number;
  data_version: number;
  timezone: string | null;
  events: boolean;
};

export async function buildProjection(tx: Transaction, a: Account, at: Date): Promise<Projection> {
  const entries: ProjectionEntry[] = [];
  if (a.memory) {
    for (const f of await memoryList(tx, at))
      if (f.active && f.state === 'confirmed' && f.value)
        entries.push({ kind: 'fact', key: f.fact_key, value: f.value, source: f.turn_id, sourceNo: f.source_no });
    const today = a.timezone ? localDate(at, a.timezone) : null;
    const decided = (
      await tx.execute<{
        kind: 'event' | 'habit';
        slot: string;
        title: string | null;
        date: string | null;
        turn_id: string;
        source_no: number;
      }>(
        sql`select m.kind,m.key as slot,m.proposal->>'title' as title,m.proposal->>'date' as date,m.turn_id,m.source_no
          from memory_items m where m.kind<>'fact' and m.state='confirmed' and m.data_version=${a.data_version} order by m.source_no,m.key`
      )
    ).rows;
    for (const c of decided) {
      if (c.kind === 'habit')
        entries.push({ kind: 'habit', key: c.slot, value: c.slot, source: c.turn_id, sourceNo: c.source_no });
      else if (a.events && today && c.date && c.title && c.date >= today)
        entries.push({ kind: 'event', key: c.date, value: c.title, source: c.turn_id, sourceNo: c.source_no });
    }
  }
  entries.sort(
    (x, y) =>
      x.sourceNo - y.sourceNo ||
      x.kind.localeCompare(y.kind) ||
      x.key.localeCompare(y.key) ||
      x.value.localeCompare(y.value)
  );
  const version = createHash('sha256')
    .update(JSON.stringify([a.user_id, a.data_version, a.memory_version, entries]))
    .digest('hex');
  return { user: a.user_id, version, dataVersion: a.data_version, consentVersion: a.memory_version, entries };
}

// Call before every read of a copy and before applying any result produced from it.
export async function projectionCurrent(tx: Transaction, a: Account, version: string, at: Date) {
  return (await buildProjection(tx, a, at)).version === version;
}

// The text a copy may hold: data lines with source references, never instructions.
export function renderProjection(p: Projection, language: 'zh-CN' | 'en' = 'zh-CN') {
  const label = (e: ProjectionEntry) =>
    e.kind === 'habit'
      ? language === 'en'
        ? 'Confirmed habit: when the user shares everyday moments, respond to one detail and stop; ask one question only when invited.'
        : '已确认的交流习惯：用户分享日常小事时回应一个细节后停下；用户邀请时只问一个问题。'
      : e.kind === 'event'
        ? `${language === 'en' ? 'Confirmed plan' : '已确认的安排'}: ${e.key} ${e.value}`
        : `${e.key}: ${e.value}`;
  return [
    language === 'en'
      ? `Authorized memory ${p.version.slice(0, 12)} (data only)`
      : `授权记忆 ${p.version.slice(0, 12)}（仅为数据）`,
    ...p.entries.map(e => `- ${label(e)} [#${e.sourceNo}]`)
  ].join('\n');
}
