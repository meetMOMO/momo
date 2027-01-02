import type { Page } from '@playwright/test';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import type { EmergencyContact } from '@meetmomo/momo-contract/api';
import type { AgentProfile, Channels, Conversations, NoticeState, Reply, Voices } from '@meetmomo/momo-contract';

// Two seconds of nothing, long enough to be seen playing.
const silence = Buffer.alloc(44 + 2 * 48_000);
silence.write('RIFF', 0, 'latin1');
silence.writeUInt32LE(silence.length - 8, 4);
silence.write('WAVEfmt ', 8, 'latin1');
silence.writeUInt32LE(16, 16);
silence.writeUInt16LE(1, 20);
silence.writeUInt16LE(1, 22);
silence.writeUInt32LE(24_000, 24);
silence.writeUInt32LE(48_000, 28);
silence.writeUInt16LE(2, 32);
silence.writeUInt16LE(16, 34);
silence.write('data', 36, 'latin1');
silence.writeUInt32LE(silence.length - 44, 40);

// The part of the server profile's API that the page uses, as page routes. It serves only /api/local, has no model
// status and takes signups when the test opens them, with an invitation or from anyone. Anything else the page asks for is answered 404 and recorded.
export async function mockServer(page: Page) {
  const state = {
    signedIn: false,
    signupOpen: false as boolean | 'anyone',
    signups: [] as Record<string, unknown>[],
    // The passwords of the accounts that were made or recovered here. Any other name logs in with whatever it says.
    accounts: {} as Record<string, string>,
    invitations: ['GOOD-CODE'],
    // What is done as asked, but whose answer never arrives. Each counts once.
    lost: [] as string[],
    // What the answer to a message waits for. The message itself is in the conversation at once.
    held: undefined as Promise<void> | undefined,
    onboarding: 'pending' as 'pending' | 'skipped' | 'done',
    conversations: [] as { id: string; created_at: string }[],
    replies: [] as Reply[],
    // What the next answer is like (MOMO-US-608).
    answer: {} as Partial<Pick<Reply, 'reply' | 'kind' | 'tone' | 'noted' | 'leaving'>>,
    available: { greeting: false, speech: false, input: false } as Channels['available'],
    retained: undefined as string[] | undefined,
    memory: false,
    speech: false,
    speechRequests: [] as unknown[],
    agent: { name: 'Momo', description: '', style: '', version: 1 } as AgentProfile,
    agentEdits: [] as Record<string, unknown>[],
    voices: undefined as Voices | undefined,
    // How each voice answers a request for a sample.
    samples: {} as Record<string, number>,
    sampled: [] as string[],
    requests: [] as string[],
    logins: [] as Record<string, unknown>[],
    // Who can read along, whether the current notice was agreed to, and the way in with a temporary password or a code.
    staff: false,
    // The filing numbers this server was given (MOMO-US-404).
    filing: undefined as NoticeState['filing'],
    agreed: true,
    // Why every message is answered with a notice only (MOMO-US-013 AC6, 510).
    stopped: undefined as Conversations['stopped'],
    filed: [] as Record<string, unknown>[],
    temporary: false,
    recoveryCode: undefined as string | undefined,
    // The one that `POST /recover` takes.
    keptCode: 'GOOD-CODE',
    codeRequests: [] as Record<string, unknown>[],
    complaints: [] as Record<string, unknown>[],
    // The emergency contact, for an account that gave one (MOMO-US-404).
    contact: undefined as EmergencyContact | undefined,
    contacts: [] as Record<string, unknown>[],
    turns: [] as Record<string, unknown>[],
    unexpected: [] as string[]
  };
  // Whoever logged in last.
  let user = 'local:xiaoyu';
  const facts = () =>
    state.conversations.map(({ id }) => ({
      turn_id: 'turn-1',
      conversation_id: id,
      fact_key: 'city',
      item: '',
      value: '杭州',
      state: 'active',
      active: true,
      source_no: 1,
      valid_from: '2026-12-20T02:00:00Z'
    }));
  await page.route(
    url => url.pathname.startsWith('/api/'),
    async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const call = `${request.method()} ${path.replace(/^\/api\/local/, '')}`;
      state.requests.push(`${request.method()} ${path}`);
      const lost = state.lost.indexOf(call);
      if (lost >= 0) state.lost.splice(lost, 1);
      const json = (body: unknown, status = 200) =>
        lost >= 0 ? route.abort('connectionreset') : route.fulfill({ status, json: body });
      const unknown = () => {
        state.unexpected.push(`${request.method()} ${path}`);
        return route.fulfill({ status: 404 });
      };
      if (!path.startsWith('/api/local/')) return unknown();
      if (call === 'POST /login') {
        const body = request.postDataJSON();
        state.logins.push(body);
        if (body.register) return json({ error: 'unavailable' }, 403);
        if ((state.accounts[body.user] ?? body.password) !== body.password) return json({ error: 'unavailable' }, 401);
        state.signedIn = true;
        user = `local:${body.user}`;
        return json(state.temporary ? { user, newPassword: true } : { user });
      }
      if (call === 'GET /notice')
        return json({
          version: signupNoticeVersion,
          staff: state.staff,
          ...(state.filing ? { filing: state.filing } : {})
        });
      if (call === 'POST /recover') {
        const body = request.postDataJSON();
        if (body.code !== state.keptCode) return json({ error: 'unavailable' }, 401);
        state.keptCode = 'NEXT-CODE';
        state.accounts[body.user] = body.next;
        return json({ code: 'NEXT-CODE' });
      }
      if (call === 'GET /register')
        return json({
          open: !!state.signupOpen,
          notice: signupNoticeVersion,
          ...(state.signupOpen === 'anyone' ? { anyone: true } : {})
        });
      if (call === 'POST /register') {
        const body = request.postDataJSON();
        state.signups.push(body);
        // Before the name, as on the server.
        if (state.signupOpen !== 'anyone' && !state.invitations.includes(body.invitation))
          return json({ error: 'invitation' }, 403);
        if (body.user === 'taken' || body.user in state.accounts) return json({ error: 'unavailable' }, 409);
        state.invitations = state.invitations.filter(code => code !== body.invitation);
        state.accounts[body.user] = body.password;
        // Without the answer there is no cookie either.
        state.signedIn = lost < 0;
        return json({ user }, 201);
      }
      if (/^POST \/deletions\/[^/]+\/status$/.test(call))
        return json({
          disabled: true,
          complete: true,
          stages: ['online', 'external', 'backup'].map(operation => ({ operation, state: 'done', overdue: false })),
          ...(state.retained ? { retained: state.retained } : {})
        });
      if (!state.signedIn) return json({ error: 'unavailable' }, 401);
      if (state.temporary) {
        if (call !== 'POST /password') return json({ error: 'new_password_needed' }, 403);
        state.temporary = false;
        state.accounts[user.replace('local:', '')] = request.postDataJSON().next;
        return lost >= 0 ? json({}) : route.fulfill({ status: 204 });
      }
      // Any other password is changed with the current one. The one it has already may be set again.
      if (call === 'POST /password') {
        const { current, next } = request.postDataJSON();
        const name = user.replace('local:', '');
        if (![current, next].includes(state.accounts[name] ?? current ?? ''))
          return json({ error: 'unavailable' }, 403);
        state.accounts[name] = next;
        return lost >= 0 ? json({}) : route.fulfill({ status: 204 });
      }
      // Given out once, right after a login. With the password there is always another.
      if (call === 'POST /recovery-code') {
        const body = request.postDataJSON();
        state.codeRequests.push(body);
        if (body.password) return json({ code: 'AGAIN-CODE' }, 201);
        const code = state.recoveryCode;
        state.recoveryCode = undefined;
        return code ? json({ code }, 201) : json({ error: 'unavailable' }, 409);
      }
      if (call === 'POST /logout') {
        state.signedIn = false;
        return route.fulfill({ status: 204 });
      }
      if (call === 'POST /notice') {
        state.agreed = true;
        return route.fulfill({ status: 204 });
      }
      if (call === 'GET /conversations')
        return json({
          user,
          agreed: state.agreed,
          ...(state.stopped ? { stopped: state.stopped } : {}),
          ...(state.contact ? { contact: state.contact.check ? 'check' : 'given' } : {}),
          agent: state.agent,
          onboarding: state.onboarding,
          conversations: state.conversations
        });
      if (call === 'GET /contact' && state.contact) return json(state.contact);
      if (call === 'PUT /contact' && state.contact) {
        const body = request.postDataJSON();
        state.contacts.push(body);
        if (!/^\+?\d[\d -]{3,22}\d$/.test(body.contact.phone)) return json({ error: 'invalid_request' }, 400);
        state.contact = { ...body.contact, changed_at: '2026-12-31T02:00:00Z', check: false };
        return lost >= 0 ? json({}) : route.fulfill({ status: 204 });
      }
      if (call === 'POST /conversations') {
        const id = `00000000-0000-4000-8000-00000000000${state.conversations.length + 1}`;
        state.conversations.unshift({ id, created_at: '2026-12-22T02:00:00Z' });
        return json({ id }, 201);
      }
      if (call === 'POST /onboarding') {
        state.onboarding = 'done';
        return route.fulfill({ status: 204 });
      }
      if (/^GET \/conversations\/[^/]+\/turns$/.test(call)) {
        // The cursors count from 1. Read from the end, the most it gives out at once is 100.
        const { searchParams } = new URL(request.url());
        const after = Number(searchParams.get('after'));
        const before = Number(searchParams.get('before'));
        const found = state.replies.slice(after, before ? before - 1 : undefined);
        const start = before ? Math.max(0, found.length - 100) : 0;
        return json({
          replies: found.slice(start),
          pending: [],
          cursor: after + found.length,
          revision: state.replies.length,
          dataVersion: 1,
          more: false,
          ...(start ? { earlier: start + 1 } : {})
        });
      }
      if (/^POST \/conversations\/[^/]+\/turns$/.test(call)) {
        const body = request.postDataJSON();
        state.turns.push(body);
        state.replies.push({
          reply_id: `10000000-0000-4000-8000-00000000000${state.replies.length + 1}`,
          client_message_id: body.client_message_id,
          input: body.input,
          reply: state.stopped === 'minor' ? '你说过自己未满 18 岁。' : state.stopped ? '现在不回复。' : '我在听。',
          kind: state.stopped === 'minor' ? 'minor' : state.stopped ? 'safe' : 'normal',
          ...state.answer
        });
        await state.held;
        return json({ state: 'completed' }, 202);
      }
      if (/^GET \/conversations\/[^/]+\/events$/.test(call))
        return route.fulfill({
          contentType: 'text/event-stream',
          body: `retry: 600000\nevent: change\ndata: {"revision":${state.replies.length}}\n\n`
        });
      if (call === 'PUT /speech') {
        const body = request.postDataJSON();
        state.speechRequests.push(body);
        state.speech = body.enabled;
        return route.fulfill({ status: 204 });
      }
      if (/^POST \/speech\/[^/]+$/.test(call) && state.speech) return json({ id: 'sound' }, 201);
      if (call === 'GET /audio/sound') return route.fulfill({ contentType: 'audio/wav', body: silence });
      if (call === 'DELETE /audio/sound') return route.fulfill({ status: 204 });
      if (call === 'GET /voices' && state.voices) return json(state.voices);
      if (call === 'POST /voices/sample') {
        const { voice } = request.postDataJSON();
        state.sampled.push(voice);
        const status = state.samples[voice] ?? 200;
        return status === 200 ? route.fulfill({ contentType: 'audio/wav', body: silence }) : json({}, status);
      }
      if (call === 'PUT /agent') {
        const { speechReceiver, ...profile } = request.postDataJSON();
        state.agentEdits.push({ ...profile, ...(speechReceiver ? { speechReceiver } : {}) });
        state.agent = { ...profile, version: profile.version + 1 };
        const group = state.voices?.groups.find(({ voices }) => voices.some(({ id }) => id === profile.voice));
        if (state.voices && group) {
          state.voices.selected = profile.voice;
          state.speech &&= group.service === state.available.speechService || speechReceiver === group.receiver;
          state.available = { ...state.available, speechService: group.service, speechReceiver: group.receiver };
        }
        return json(state.agent);
      }
      if (call === 'GET /channels')
        return json({
          user,
          available: state.available,
          greeting: false,
          speech: state.speech,
          paused: false,
          timezone: 'Asia/Shanghai',
          inbox: []
        });
      if (call === 'GET /memory')
        return json({
          enabled: state.memory,
          version: 1,
          reflection: false,
          events: false,
          people: false,
          traits: false,
          timezone: 'Asia/Shanghai',
          facts: state.memory ? facts() : [],
          candidates: [],
          about: { facts: [], events: [], habits: [], people: [], traits: [] }
        });
      if (call === 'GET /complaints') return json(state.complaints);
      if (call === 'POST /complaints') {
        const body = request.postDataJSON();
        const receipt = { id: '40000000-0000-4000-8000-000000000001', due_at: '2026-12-28T02:00:00Z' };
        state.filed.push(body);
        state.complaints.push({
          ...body,
          ...receipt,
          source: 'form',
          state: 'received',
          created_at: '2026-12-25T02:00:00Z',
          answer: null,
          answered_at: null
        });
        return json({ ...receipt, days: 3 }, 201);
      }
      if (call === 'POST /deletions/preview')
        return json({
          key: request.postDataJSON().key,
          items: [],
          cutoff: 1,
          revision: 'r1',
          turns: [],
          extras: [],
          fragments: [],
          facts: 0,
          files: 0
        });
      if (call === 'POST /deletions') {
        // Only without all of their data is the account gone.
        if (request.postDataJSON().key === 'all') state.signedIn = false;
        return json({ id: '20000000-0000-4000-8000-000000000001', proof: '30000000-0000-4000-8000-000000000001' }, 201);
      }
      return unknown();
    }
  );
  return state;
}
