import type { Page } from '@playwright/test';
import type { Channels, Reply } from '@meetmomo/momo-contract';

// The part of the server profile's API that the page uses, as page routes. It serves only /api/local, has no model
// status and takes no registration. Anything else the page asks for is answered 404 and recorded.
export async function mockServer(page: Page) {
  const state = {
    signedIn: false,
    onboarding: 'pending' as 'pending' | 'skipped' | 'done',
    conversations: [] as { id: string; created_at: string }[],
    replies: [] as Reply[],
    available: { greeting: false, speech: false, input: false } as Channels['available'],
    retained: undefined as string[] | undefined,
    memory: false,
    speech: false,
    speechRequests: [] as unknown[],
    requests: [] as string[],
    logins: [] as Record<string, unknown>[],
    turns: [] as Record<string, unknown>[],
    unexpected: [] as string[]
  };
  const user = 'local:xiaoyu';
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
      const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
      const unknown = () => {
        state.unexpected.push(`${request.method()} ${path}`);
        return route.fulfill({ status: 404 });
      };
      if (!path.startsWith('/api/local/')) return unknown();
      if (call === 'POST /login') {
        const body = request.postDataJSON();
        state.logins.push(body);
        if (body.register) return json({ error: 'unavailable' }, 403);
        state.signedIn = true;
        return json({ user });
      }
      if (/^POST \/deletions\/[^/]+\/status$/.test(call))
        return json({
          disabled: true,
          complete: true,
          stages: ['online', 'external', 'backup'].map(operation => ({ operation, state: 'done', overdue: false })),
          ...(state.retained ? { retained: state.retained } : {})
        });
      if (!state.signedIn) return json({ error: 'unavailable' }, 401);
      if (call === 'GET /conversations')
        return json({
          user,
          agent: { name: 'Momo', description: '', style: '', version: 1 },
          onboarding: state.onboarding,
          conversations: state.conversations
        });
      if (call === 'POST /conversations') {
        const id = `00000000-0000-4000-8000-00000000000${state.conversations.length + 1}`;
        state.conversations.unshift({ id, created_at: '2026-12-22T02:00:00Z' });
        return json({ id }, 201);
      }
      if (call === 'POST /onboarding') {
        state.onboarding = 'done';
        return route.fulfill({ status: 204 });
      }
      if (/^GET \/conversations\/[^/]+\/turns$/.test(call))
        return json({
          replies: state.replies,
          pending: [],
          cursor: state.replies.length,
          revision: state.replies.length,
          dataVersion: 1,
          more: false
        });
      if (/^POST \/conversations\/[^/]+\/turns$/.test(call)) {
        const body = request.postDataJSON();
        state.turns.push(body);
        state.replies.push({
          reply_id: `10000000-0000-4000-8000-00000000000${state.replies.length + 1}`,
          client_message_id: body.client_message_id,
          input: body.input,
          reply: '我在听。',
          kind: 'normal'
        });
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
      if (call === 'GET /complaints') return json([]);
      if (call === 'POST /deletions/preview')
        return json({
          key: 'all',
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
        state.signedIn = false;
        return json({ id: '20000000-0000-4000-8000-000000000001', proof: '30000000-0000-4000-8000-000000000001' }, 201);
      }
      return unknown();
    }
  );
  return state;
}
