import type { SpeakerModel } from '@meetmomo/momo-contract';
import type { SpeakerIdentityState } from './speaker-verification.js';

const databaseName = 'momo-speaker-identities';
const keyRecord = 'device-key';
const epochStore = 'epochs';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const lifetime = 24 * 60 * 60 * 1000;
const changeChannel = 'momo-speaker-changes';
// `epoch` is the account write epoch the record was sealed under. It is bound into the AES-GCM additional data, so a
// record cannot be re-labelled with a newer epoch. Records written before the epoch existed have none.
type IdentityRecord = { id: string; revision: string; iv: number[]; data: ArrayBuffer; epoch?: number };

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexeddb request failed'));
  });
}

// Web Crypto is asynchronous and cannot keep an IndexedDB transaction open. Serialize the entire
// read/modify/write across tabs, including initial device-key creation, and check the reader's revision.
async function locked<T>(action: (db: IDBDatabase) => Promise<T>): Promise<T> {
  return navigator.locks.request(databaseName, async () => {
    const request = indexedDB.open(databaseName, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('keys')) request.result.createObjectStore('keys');
      if (!request.result.objectStoreNames.contains('identities'))
        request.result.createObjectStore('identities', { keyPath: 'id' });
      if (!request.result.objectStoreNames.contains(epochStore)) request.result.createObjectStore(epochStore);
    };
    const db = await requestResult(request);
    try {
      return await action(db);
    } finally {
      db.close();
    }
  });
}

function commit(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write failed'));
  });
}

async function deviceKey(db: IDBDatabase) {
  const key = await requestResult<CryptoKey | undefined>(db.transaction('keys').objectStore('keys').get(keyRecord));
  if (key) return key;
  const created = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const tx = db.transaction('keys', 'readwrite');
  tx.objectStore('keys').add(created, keyRecord);
  await commit(tx);
  return created;
}

function recordsFor(user: string) {
  return IDBKeyRange.bound(`${user}/`, `${user}/\uffff`);
}

function readRecord(db: IDBDatabase, id: string) {
  return requestResult<IdentityRecord | undefined>(db.transaction('identities').objectStore('identities').get(id));
}

async function epochOf(db: IDBDatabase, user: string) {
  return (await requestResult<number | undefined>(db.transaction(epochStore).objectStore(epochStore).get(user))) ?? 0;
}

// The newest revision of each record is also remembered next to the epoch. A copy of an older revision, restored
// from a backup into the same store, then no longer matches and is treated as absent.
const headKey = (id: string) => `head:${id}`;

const additionalData = (record: Pick<IdentityRecord, 'id' | 'revision' | 'epoch'>) =>
  encoder.encode(
    record.epoch === undefined ? `${record.id}/${record.revision}` : `${record.id}/${record.revision}/${record.epoch}`
  );

async function decode(db: IDBDatabase, record: IdentityRecord) {
  const key = await deviceKey(db);
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: Uint8Array.from(record.iv), additionalData: additionalData(record) },
    key,
    record.data
  );
  const state: SpeakerIdentityState = JSON.parse(decoder.decode(bytes));
  if (!Array.isArray(state.known) || !Array.isArray(state.pending)) throw new Error('Invalid speaker registry');
  return state;
}

// Never serialize a participant's name, the owner's enrollment, audio, scores or an active consent checkbox.
// A page that dies mid-call cannot write a hangup time. In that case use its last live observation.
async function seal(db: IDBDatabase, id: string, state: SpeakerIdentityState, epoch: number, signal?: AbortSignal) {
  const key = await deviceKey(db);
  const revision = crypto.randomUUID();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = {
    embeddingModel: state.embeddingModel,
    known: state.known.map(({ personId, conversationId, embedding }) => ({ personId, conversationId, embedding })),
    pending: state.pending
      .map(({ id, count, firstSeen, lastSeen, expiresAt, conversationId, embedding }) => ({
        id,
        count,
        firstSeen,
        lastSeen,
        expiresAt: expiresAt || lastSeen + lifetime,
        conversationId,
        embedding
      }))
      .filter(candidate => candidate.expiresAt > Date.now())
  };
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: additionalData({ id, revision, epoch }) },
    key,
    encoder.encode(JSON.stringify(payload))
  );
  signal?.throwIfAborted();
  return { id, revision, iv: Array.from(iv), data, epoch } satisfies IdentityRecord;
}

// The caller holds the database lock, so the epoch cannot change between sealing and this transaction.
async function write(db: IDBDatabase, user: string, id: string, state: SpeakerIdentityState, signal?: AbortSignal) {
  const record = await seal(db, id, state, await epochOf(db, user), signal);
  const tx = db.transaction(['identities', epochStore], 'readwrite');
  tx.objectStore('identities').put(record);
  tx.objectStore(epochStore).put(record.revision, headKey(id));
  await commit(tx);
  return record.revision;
}

async function purge(db: IDBDatabase, id: string) {
  const tx = db.transaction('identities', 'readwrite');
  tx.objectStore('identities').delete(id);
  await commit(tx);
}

// A record is current only when it was sealed under the account's present epoch and is the newest revision written.
// Anything else is a copy that survived a deletion or an edit (for instance restored from a backup) and is dropped.
// Records from before epochs existed are kept once, and re-sealed, only while the account has never deleted anything
// and no head was ever written for them. A head means the record was already migrated, so an old-format copy is stale.
async function isCurrent(db: IDBDatabase, record: IdentityRecord, epoch: number) {
  if (record.epoch !== undefined && record.epoch !== epoch) return false;
  const head = await requestResult<string | undefined>(
    db.transaction(epochStore).objectStore(epochStore).get(headKey(record.id))
  );
  if (record.epoch === undefined) return epoch === 0 && head === undefined;
  return head === record.revision;
}

async function read(db: IDBDatabase, user: string, id: string) {
  const record = await readRecord(db, id);
  if (!record) return;
  const legacy = record.epoch === undefined;
  if (!(await isCurrent(db, record, await epochOf(db, user)))) {
    await purge(db, id);
    return;
  }
  const state = await decode(db, record);
  const pending = state.pending.filter(item => item.expiresAt > Date.now());
  const revision =
    !legacy && pending.length === state.pending.length
      ? record.revision
      : await write(db, user, id, { ...state, pending });
  return { state: { ...state, pending }, revision };
}

function announce(user: string) {
  const channel = new BroadcastChannel(changeChannel);
  channel.postMessage(user);
  channel.close();
}

export function watchSpeakerIdentity(user: string, invalidate: () => void) {
  const channel = new BroadcastChannel(changeChannel);
  channel.onmessage = event => {
    if (event.data === user) invalidate();
  };
  return () => channel.close();
}

/** A session is opened only by explicit consent. Revocation or a newer edit invalidates all stale writers. */
export async function openSpeakerIdentity(user: string, model: SpeakerModel, signal: AbortSignal) {
  const id = `${user}/${model}`;
  const { state, revision, epoch } = await locked(async db => {
    signal.throwIfAborted();
    // Read first: it may purge a stale record. The epoch itself is never changed by a read.
    const existing = await read(db, user, id);
    const epoch = await epochOf(db, user);
    if (existing) return { ...existing, epoch };
    signal.throwIfAborted();
    const state: SpeakerIdentityState = { embeddingModel: model, pending: [], known: [] };
    return { state, revision: await write(db, user, id, state, signal), epoch };
  });
  signal.throwIfAborted();
  let current = revision;
  return {
    state,
    current: () =>
      locked(
        async db =>
          !signal.aborted && (await epochOf(db, user)) === epoch && (await readRecord(db, id))?.revision === current
      ),
    save: async (snapshot: SpeakerIdentityState) => {
      // Hangup queues one final expiry update before closing the session. No later calls may enqueue work.
      if (signal.aborted) return false;
      return locked(async db => {
        if (
          (await epochOf(db, user)) !== epoch ||
          snapshot.embeddingModel !== model ||
          (await readRecord(db, id))?.revision !== current
        )
          return false;
        current = await write(db, user, id, snapshot, signal);
        return true;
      });
    }
  };
}

// The relationship graph needs only identifiers and anonymous candidate metadata.
export async function speakerSummary(user: string, model: SpeakerModel) {
  return locked(async db => {
    const state = (await read(db, user, `${user}/${model}`))?.state;
    return {
      known: state?.known.map(item => item.personId) ?? [],
      pending: state?.pending.map(({ id, firstSeen, count, expiresAt }) => ({ id, firstSeen, count, expiresAt })) ?? []
    };
  });
}

async function removeMatching(
  user: string,
  remove?: (item: { conversationId?: string; personId?: string }) => boolean
) {
  try {
    await locked(async db => {
      const previous = await epochOf(db, user);
      const epoch = previous + 1;
      const records = await requestResult<IdentityRecord[]>(
        db.transaction('identities').objectStore('identities').getAll(recordsFor(user))
      );
      // Seal every survivor under the new epoch first, then advance the epoch and swap the records in one
      // transaction. A page that dies halfway therefore leaves either the old world or the new one.
      const sealed = new Map<string, IdentityRecord | undefined>();
      for (const record of records) {
        let replacement: IdentityRecord | undefined;
        // Older spectral prototypes are not interoperable with either model. Always include them in cleanup.
        // A copy that is not the account's current record must not be re-sealed into the new epoch.
        if (remove && record.revision && (await isCurrent(db, record, previous))) {
          const state = await decode(db, record).catch(() => undefined);
          if (state) {
            const pending = state.pending.filter(item => !remove(item));
            const known = state.known.filter(item => !remove(item));
            // Rotate the revision even for an empty record. Another tab may have the first matching
            // observation or confirmation in memory, before its first IndexedDB write.
            replacement = await seal(db, record.id, { ...state, pending, known }, epoch);
          }
        }
        sealed.set(record.id, replacement);
      }
      const tx = db.transaction(['identities', epochStore], 'readwrite');
      tx.objectStore(epochStore).put(epoch, user);
      for (const [id, replacement] of sealed) {
        if (replacement) {
          tx.objectStore('identities').put(replacement);
          tx.objectStore(epochStore).put(replacement.revision, headKey(id));
        } else {
          tx.objectStore('identities').delete(id);
          tx.objectStore(epochStore).delete(headKey(id));
        }
      }
      await commit(tx);
    });
  } finally {
    announce(user);
  }
}

export const clearSpeakerIdentityUser = (user: string) => removeMatching(user);
export const removeSpeakerIdentityPerson = (user: string, id: string) =>
  removeMatching(user, item => item.personId === id);
export const removeSpeakerIdentityConversation = (user: string, id: string) =>
  removeMatching(user, item => item.conversationId === id);
export const clearPendingSpeakers = (user: string) => removeMatching(user, item => !item.personId);
