import type { SpeakerIdentityState } from './speaker-verification';

const databaseName = 'momo-speaker-identities';
const databaseVersion = 1;
const keyRecord = 'device-key';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let memoryKey: CryptoKey | undefined;

type IdentityRecord = { id: string; iv: number[]; data: ArrayBuffer };

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys');
      if (!db.objectStoreNames.contains('identities')) db.createObjectStore('identities', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexeddb unavailable'));
  });
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexeddb request failed'));
  });
}

async function encryptionKey(db: IDBDatabase) {
  if (memoryKey) return memoryKey;
  const existing = (await requestResult(db.transaction('keys').objectStore('keys').get(keyRecord))) as
    CryptoKey | undefined;
  if (existing) {
    memoryKey = existing;
    return existing;
  }
  const created = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await requestResult(db.transaction('keys', 'readwrite').objectStore('keys').put(created, keyRecord));
  memoryKey = created;
  return created;
}

function storageId(user: string, conversation: string) {
  return `${user}/${conversation}`;
}

export async function loadSpeakerIdentity(user: string, conversation: string) {
  try {
    const db = await openDatabase();
    const record = (await requestResult(
      db.transaction('identities').objectStore('identities').get(storageId(user, conversation))
    )) as IdentityRecord | undefined;
    if (!record) return undefined;
    const key = await encryptionKey(db);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(record.iv) }, key, record.data);
    return JSON.parse(decoder.decode(plain)) as SpeakerIdentityState;
  } catch {
    return undefined;
  }
}

export async function saveSpeakerIdentity(user: string, conversation: string, state: SpeakerIdentityState) {
  try {
    const db = await openDatabase();
    const key = await encryptionKey(db);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(state)));
    const record: IdentityRecord = { id: storageId(user, conversation), iv: Array.from(iv), data };
    await requestResult(db.transaction('identities', 'readwrite').objectStore('identities').put(record));
  } catch {
    // Private mode or an older browser may reject IndexedDB. The in-memory path remains usable.
  }
}

export async function clearSpeakerIdentity(user: string, conversation: string) {
  try {
    const db = await openDatabase();
    await requestResult(
      db.transaction('identities', 'readwrite').objectStore('identities').delete(storageId(user, conversation))
    );
  } catch {
    // There is nothing to clear when IndexedDB is unavailable.
  }
}

export async function clearSpeakerIdentityUser(user: string) {
  try {
    const db = await openDatabase();
    const transaction = db.transaction('identities', 'readwrite');
    const store = transaction.objectStore('identities');
    await new Promise<void>((resolve, reject) => {
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const current = cursor.result;
        if (!current) return resolve();
        if (String(current.key).startsWith(`${user}/`)) current.delete();
        current.continue();
      };
      cursor.onerror = () => reject(cursor.error ?? new Error('indexeddb cursor failed'));
    });
  } catch {
    // There is nothing to clear when IndexedDB is unavailable.
  }
}

/** Remove one relationship-graph person from every local voice identity record. */
export async function removeSpeakerIdentityPerson(user: string, personId: string) {
  if (!personId) return;
  try {
    const db = await openDatabase();
    const records = (await requestResult(
      db.transaction('identities').objectStore('identities').getAll()
    )) as IdentityRecord[];
    const key = await encryptionKey(db);
    for (const record of records) {
      if (!record.id.startsWith(`${user}/`)) continue;
      let state: SpeakerIdentityState;
      try {
        const plain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: Uint8Array.from(record.iv) },
          key,
          record.data
        );
        state = JSON.parse(decoder.decode(plain)) as SpeakerIdentityState;
      } catch {
        continue;
      }
      const pending = (state.pending ?? []).filter(candidate => candidate.personId !== personId);
      const known = (state.known ?? []).filter(item => item.personId !== personId);
      if (pending.length === (state.pending ?? []).length && known.length === (state.known ?? []).length) continue;
      if (pending.length === 0 && known.length === 0 && !state.enabled) {
        await requestResult(db.transaction('identities', 'readwrite').objectStore('identities').delete(record.id));
        continue;
      }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        encoder.encode(JSON.stringify({ ...state, pending, known }))
      );
      await requestResult(
        db
          .transaction('identities', 'readwrite')
          .objectStore('identities')
          .put({ id: record.id, iv: Array.from(iv), data } satisfies IdentityRecord)
      );
    }
  } catch {
    // Private mode or an older browser may reject IndexedDB. There is no local record to clean up there.
  }
}

/** Remove only the candidates and bindings first observed in one deleted conversation. */
export async function removeSpeakerIdentityConversation(user: string, conversation: string) {
  if (!conversation) return;
  try {
    const db = await openDatabase();
    const records = (await requestResult(
      db.transaction('identities').objectStore('identities').getAll()
    )) as IdentityRecord[];
    const key = await encryptionKey(db);
    for (const record of records) {
      if (!record.id.startsWith(`${user}/`)) continue;
      let state: SpeakerIdentityState;
      try {
        const plain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: Uint8Array.from(record.iv) },
          key,
          record.data
        );
        state = JSON.parse(decoder.decode(plain)) as SpeakerIdentityState;
      } catch {
        continue;
      }
      const pending = (state.pending ?? []).filter(candidate => candidate.conversationId !== conversation);
      const known = (state.known ?? []).filter(item => item.conversationId !== conversation);
      if (pending.length === (state.pending ?? []).length && known.length === (state.known ?? []).length) continue;
      if (pending.length === 0 && known.length === 0 && !state.enabled) {
        await requestResult(db.transaction('identities', 'readwrite').objectStore('identities').delete(record.id));
        continue;
      }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        encoder.encode(JSON.stringify({ ...state, pending, known }))
      );
      await requestResult(
        db
          .transaction('identities', 'readwrite')
          .objectStore('identities')
          .put({ id: record.id, iv: Array.from(iv), data } satisfies IdentityRecord)
      );
    }
  } catch {
    // Private mode or an older browser may reject IndexedDB. There is no local record to clean up there.
  }
}
