import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { expect, test, vi } from 'vitest';
import type { MemoryProposal } from '@meetmomo/momo-contract';
import { memoryCopy } from '@meetmomo/momo-wording';

// The page imports the chat client, which reads the page address when loaded.
vi.stubGlobal('window', { location: { pathname: '/local' } });
const { Candidates } = await import('../src/memory-panel.tsx');

// MOMO-US-119 AC8 · what a plan says and offers in each state. Pressing the buttons is in browser/notes.spec.ts, and what
// they do on the server in amend.integration.ts and privacy.integration.ts.
const plan = (state: string, sources?: number[]) =>
  ({
    id: 'e1',
    kind: 'event',
    state,
    proposal: { title: '看牙', date: '2027-01-02' },
    revision: 2,
    source_no: 3,
    ...(sources ? { sources } : {}),
    conversation_id: 'c1',
    created_at: '2026-12-21T00:00:00Z',
    decided_at: null,
    expired: false
  }) as MemoryProposal;
const page = (item: MemoryProposal) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(Candidates, { settings: { candidates: [item] } as never, act: () => {} })
    )
  );
const text = memoryCopy['zh-CN'];

test('AC8 · 停用的安排写明原因，给出和记下的事一样的两个选择，不说成已撤回', () => {
  const held = page(plan('held', [3, 5]));
  expect(held).toContain(text.notes.held);
  expect(held).toContain(`>${text.notes.keep}</button>`);
  expect(held).toContain(`>${text.notes.drop}</button>`);
  expect(held).toContain(text.sourceMessage(5));
  for (const other of [text.withdrawnCandidate, text.currentFact, text.endCandidate, text.withdrawCandidate])
    expect(held).not.toContain(other);
});

test('AC8 · 在用的和撤回的安排照旧', () => {
  const used = page(plan('confirmed'));
  expect(used).toContain(text.currentFact);
  expect(used).toContain(`>${text.withdrawCandidate}</button>`);
  expect(page(plan('withdrawn'))).toContain(text.withdrawnCandidate);
  for (const state of ['confirmed', 'withdrawn', 'ended', 'superseded']) {
    expect(page(plan(state))).not.toContain(text.notes.held);
    expect(page(plan(state))).not.toContain(text.notes.keep);
  }
});
