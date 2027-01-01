import { expect, test } from 'vitest';
import {
  agentEdit,
  agentInput,
  complaintCategories,
  complaintRequest,
  deletionRequest,
  deletionScope,
  factKeys,
  feedbackCategories,
  feedbackNoteLimit,
  loginRequest,
  messageRequest,
  onboardingChoice,
  onboardingHint,
  pendingReview,
  replyFeedbackRequest,
  voiceSample
} from '../dist/index.js';

const id = '7d0f6a7e-3b1c-4a57-9d55-2f1f7c8b3a10';

test('a message needs a client id and visible text, at most 2000 characters', () => {
  expect(messageRequest.parse({ client_message_id: id, input: '你好' })).toEqual({
    client_message_id: id,
    input: '你好'
  });
  expect(() => messageRequest.parse({ client_message_id: id, input: '   ' })).toThrow();
  expect(() => messageRequest.parse({ client_message_id: id, input: 'x'.repeat(2001) })).toThrow();
  expect(() => messageRequest.parse({ client_message_id: id, input: '你好\0' })).toThrow();
  expect(() => messageRequest.parse({ client_message_id: 'not-a-uuid', input: 'hi' })).toThrow();
  expect(() => messageRequest.parse({ client_message_id: id, input: 'hi', extra: true })).toThrow();
});

test('a deletion names a fact key or all, and its revision is a 64-character digest', () => {
  expect(deletionScope.parse({ key: 'city' })).toEqual({ key: 'city', extras: [] });
  expect(() => deletionScope.parse({ key: 'password' })).toThrow();
  expect(() => deletionRequest.parse({ key: 'all', revision: 'short' })).toThrow();
  expect(deletionRequest.parse({ key: 'all', revision: 'a'.repeat(64) }).extras).toEqual([]);
  expect(factKeys).toContain('color');
});

test('login and agent profiles reject oversized or malformed values', () => {
  expect(() => loginRequest.parse({ user: '', password: 'x' })).toThrow();
  expect(agentInput.parse({ name: ' Momo ', description: '', style: '', version: 0 }).name).toBe('Momo');
  expect(() => agentInput.parse({ name: '-x', description: '', style: '', version: 0 })).toThrow();
  expect(() => agentInput.parse({ name: 'Momo', description: 'a\0b', style: '', version: 0 })).toThrow();
});

test('the first-run choice is skip, or one boolean for each of the five items, never greeting or speech', () => {
  const none = { memory: false, reflection: false, events: false, people: false, traits: false };
  expect(onboardingChoice.parse({ action: 'skip' })).toEqual({ action: 'skip' });
  expect(onboardingChoice.parse({ action: 'choose', ...none })).toEqual({ action: 'choose', ...none });
  expect(onboardingChoice.parse({ action: 'choose', ...none, memory: true, events: true }).action).toBe('choose');
  // A trial item needs long-term memory, as on the memory page.
  expect(() => onboardingChoice.parse({ action: 'choose', ...none, events: true })).toThrow();
  // Nothing is preselected on the user's behalf: every item must be stated.
  expect(() => onboardingChoice.parse({ action: 'choose', memory: true })).toThrow();
  expect(() => onboardingChoice.parse({ action: 'choose', ...none, greeting: true })).toThrow();
  expect(() => onboardingChoice.parse({ action: 'choose', ...none, speech: true })).toThrow();
  expect(() => onboardingChoice.parse({ action: 'skip', memory: true })).toThrow();
  expect(() => onboardingChoice.parse({ action: 'later' })).toThrow();
});

test('the reminder request names one message and nothing else', () => {
  expect(onboardingHint.parse({ client_message_id: id })).toEqual({ client_message_id: id });
  expect(() => onboardingHint.parse({})).toThrow();
  expect(() => onboardingHint.parse({ client_message_id: id, input: '我住在苏州' })).toThrow();
});

test('013 · a complaint names a kind, a category and 1 to 2000 characters, and nothing else', () => {
  expect(complaintRequest.parse({ kind: 'complaint', category: 'content', text: ' 回复让我不舒服 ' })).toEqual({
    kind: 'complaint',
    category: 'content',
    text: '回复让我不舒服'
  });
  expect(complaintRequest.parse({ kind: 'appeal', category: 'other', text: 'x'.repeat(2000) }).text).toHaveLength(2000);
  expect(complaintCategories).toEqual(['content', 'identity', 'privacy', 'account', 'age', 'other']);
  for (const bad of [
    { kind: 'complaint', category: 'content', text: '   ' },
    { kind: 'complaint', category: 'content', text: 'x'.repeat(2001) },
    { kind: 'praise', category: 'content', text: 'x' },
    { kind: 'complaint', category: 'billing', text: 'x' },
    { kind: 'complaint', category: 'content', text: 'a\0b' },
    { kind: 'complaint', category: 'content', text: 'x', conversation_id: id },
    { kind: 'complaint', category: 'content' }
  ])
    expect(() => complaintRequest.parse(bad)).toThrow();
});

test('012 · feedback names one of four categories, may carry a note of 1 to 500 characters, and consent needs a note', () => {
  expect(feedbackCategories).toEqual(['wrong_memory', 'inappropriate', 'too_forward', 'wrong_tone']);
  expect(feedbackNoteLimit).toBe(500);
  expect(replyFeedbackRequest.parse({ category: 'wrong_tone' })).toEqual({ category: 'wrong_tone' });
  expect(replyFeedbackRequest.parse({ category: 'wrong_tone', note: ' 太冷了 ', improve: true })).toEqual({
    category: 'wrong_tone',
    note: '太冷了',
    improve: true
  });
  expect(replyFeedbackRequest.parse({ category: 'wrong_tone', note: 'x'.repeat(500) }).note).toHaveLength(500);
  for (const bad of [
    {},
    { category: 'rude' },
    { category: 'wrong_tone', note: '   ' },
    { category: 'wrong_tone', note: 'x'.repeat(501) },
    { category: 'wrong_tone', note: 'a\0b' },
    { category: 'wrong_tone', improve: true },
    { category: 'wrong_tone', improve: 'yes', note: 'x' },
    { category: 'wrong_tone', reply: 'copied text' },
    { category: 'wrong_tone', conversation_id: id }
  ])
    expect(() => replyFeedbackRequest.parse(bad)).toThrow();
});

// MOMO-US-113 AC1, AC3: the notice counts only items waiting for a decision, by category, and leads to the newest one.
test('pending review counts only proposed items per category and names the first one', () => {
  const item = (id: string, kind: 'event' | 'habit' | 'person' | 'trait' | 'correction', state: string) => ({
    id,
    kind,
    state
  });
  expect(pendingReview([])).toEqual({
    total: 0,
    kinds: {
      event: { count: 0, first: null },
      habit: { count: 0, first: null },
      person: { count: 0, first: null },
      trait: { count: 0, first: null },
      told: { count: 0, first: null },
      correction: { count: 0, first: null }
    }
  });
  const list = [
    item('e2', 'event', 'proposed'),
    item('p1', 'person', 'confirmed'),
    item('e1', 'event', 'proposed'),
    item('t1', 'trait', 'proposed'),
    item('h1', 'habit', 'withdrawn'),
    item('t0', 'trait', 'collecting'),
    item('p2', 'person', 'proposed'),
    item('p3', 'person', 'ended'),
    item('c1', 'correction', 'proposed'),
    // Its day is over, so nobody is asked about it.
    { ...item('e0', 'event', 'proposed'), expired: true }
  ];
  expect(pendingReview(list)).toEqual({
    total: 5,
    kinds: {
      event: { count: 2, first: 'e2' },
      habit: { count: 0, first: null },
      person: { count: 1, first: 'p2' },
      trait: { count: 1, first: 't1' },
      told: { count: 0, first: null },
      correction: { count: 1, first: 'c1' }
    }
  });
  // Handling one category leaves the others as they were.
  expect(pendingReview(list.filter(c => c.kind !== 'event')).kinds.trait).toEqual({ count: 1, first: 't1' });
  expect(pendingReview(list.filter(c => c.state !== 'proposed')).total).toBe(0);
});

test('a voice is one of this machine or names the outside service it belongs to', () => {
  const profile = { name: 'Momo', description: '', style: '', version: 0 };
  for (const voice of [
    'Serena',
    'aliyun/longanlingxin_v3.1',
    'aliyun/Eldric Sage',
    'minimax/Chinese (Mandarin)_Warm_Bestie',
    'minimax/Cantonese_ProfessionalHost（F)'
  ])
    expect(agentInput.parse({ ...profile, voice }).voice).toBe(voice);
  for (const voice of ['', 'Cherry', 'openai/alloy', 'aliyun/', 'aliyun/a\nb', `aliyun/${'x'.repeat(129)}`, 7])
    expect(() => agentInput.parse({ ...profile, voice }), String(voice)).toThrow();
  // The receiver belongs to the request and is never part of the profile.
  expect(() => agentInput.parse({ ...profile, speechReceiver: 'https://a.example' })).toThrow();
  expect(agentEdit.parse({ ...profile, speechReceiver: 'https://a.example' }).speechReceiver).toBe('https://a.example');
  // Voices of this machine have no samples.
  expect(() => voiceSample.parse({ voice: 'Serena' })).toThrow();
});
