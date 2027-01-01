import {
  finishProviderCheck,
  providerConfig,
  providerRevision,
  regionOf,
  takeProviderCheck,
  type Database,
  type ProviderConfig,
  type ProviderSettings,
  type SetUp
} from '@meetmomo/momo-database';
import {
  managedProblem,
  mount,
  serviceOf,
  tryOut,
  Unsent,
  type Adapter,
  type ExternalSpeech,
  type Managed,
  type ManagedStep,
  type Mounted,
  type Provider
} from '@meetmomo/momo-llm';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { unlock } from '@meetmomo/momo-probe/secret';
import type { Engine } from './engine.js';
import { noteUnusable } from './steps.js';

// Who does what for an account, by the region it belongs to (MOMO-US-414, 511). One server and one database serve all
// regions. What differs is who writes the replies, reads them aloud and listens, and which number people in danger get.
// The console decides. A step it never set in the server's own region stays with the settings file.

// Nothing is sent anywhere. The message is still checked, so whoever needs help gets it.
const nobody = () => Promise.reject(new Unsent());
const closedProvider: Provider = { screen: nobody, generate: nobody, review: nobody, escalate: nobody };
export const speechTimeoutMs = 30_000;
// What the fault notices call these steps (MOMO-US-412).
const watched = { reply: 'generation', speech: 'speech', hearing: 'transcription' } as const;

type Region = ProviderConfig['regions'][number];
type Usable = { id: string; settings: ProviderSettings; mounted: Mounted };
type Rules = { revision: number; regions: Map<string, Partial<Engine>>; rows: Region[]; replies: Map<string, Usable> };
export type Placement = {
  // The key only this program has, which addresses may be used besides the known ones, and the server's own region.
  secret?: string;
  hosts: readonly string[];
  home?: string;
};

const managed = ({ step, adapter, settings }: SetUp): Managed => ({
  step: step as ManagedStep,
  adapter: adapter as Adapter,
  baseUrl: settings.base_url,
  model: settings.model ?? undefined,
  voices: settings.voices ?? undefined,
  daily: settings.daily ?? undefined
});
export const keyFor = (address: string) => new URL(address).origin;
function open({ settings }: SetUp, secret?: string) {
  if (!secret || !settings.sealed) return;
  try {
    return unlock(secret, settings.sealed, keyFor(settings.base_url));
  } catch {
    return;
  }
}
const within = (places: string[] | undefined, allowed: string[]) =>
  !!places?.length && places.every(place => allowed.includes(place));
const allowed = ({ settings }: Usable, region: Region) =>
  within(settings.stored_in, region.stored_in) && within(settings.computed_in, region.computed_in);

export function places(db: Database, base: Engine, { secret, hosts, home }: Placement) {
  let rules: Rules | undefined;
  let reading: Promise<Rules> | undefined;
  // Kept while nothing about them changes, so that a list of voices is asked for once.
  let mounted = new Map<string, Mounted>();

  function use(found: SetUp): Usable | undefined {
    const settings = managed(found);
    const key = open(found, secret);
    // The console looked at all of this. A restored database or a shorter list of addresses may have changed it since.
    const reason = managedProblem(settings, hosts) ?? (key ? undefined : 'key');
    if (reason) return void logger.warn('provider_unusable', { provider: found.id, reason });
    const name = JSON.stringify([found.id, found.settings]);
    const made = mounted.get(name) ?? mount(settings, key!);
    mounted.set(name, made);
    return { id: found.id, settings: found.settings, mounted: made };
  }
  async function read(): Promise<Rules> {
    const config = await providerConfig(db);
    const usable = new Map(config.providers.flatMap(found => use(found) ?? []).map(found => [found.id, found]));
    const names = new Set(config.providers.map(({ id, settings }) => JSON.stringify([id, settings])));
    mounted = new Map([...mounted].filter(([name]) => names.has(name)));
    // A message that was accepted is answered by the model it was accepted for, also after a switch. What somebody
    // stopped gets nothing any more.
    const replies = new Map([...(rules?.replies ?? [])].filter(([, { id }]) => usable.has(id)));
    for (const found of usable.values()) {
      const target = found.mounted.reply?.external?.target;
      if (target) replies.set(target, found);
    }
    const routes = new Map(config.routes.map(({ region, step, providers }) => [`${region}/${step}`, providers]));
    const regions = new Map(
      config.regions.map(region => {
        const own = region.code === home;
        const chosen = (step: ManagedStep) =>
          routes
            .get(`${region.code}/${step}`)
            ?.flatMap(id => usable.get(id) ?? [])
            .filter(found => allowed(found, region));
        // Still turned on in the console. One that somebody stopped is not in this list.
        const unusable = config.providers
          .filter(({ id, step }) => routes.get(`${region.code}/${step}`)?.includes(id))
          .filter(({ id }) => !usable.has(id) || !allowed(usable.get(id)!, region))
          .map(found => [watched[found.step as ManagedStep], serviceOf(managed(found))] as const);
        const reply = chosen('reply');
        const speech = chosen('speech')?.flatMap(({ mounted }) => mounted.speech ?? []);
        const hearing = chosen('hearing');
        const provider = reply ? reply[0]?.mounted.reply : own ? base.provider : undefined;
        const readers = speech ?? (own ? (base.externalSpeech ?? []) : []);
        const receivers = new Map<string, Provider>();
        for (const [target, found] of replies) if (allowed(found, region)) receivers.set(target, found.mounted.reply!);
        if (own && base.provider.external) receivers.set(base.provider.external.target, base.provider);
        return [
          region.code,
          {
            provider: provider ?? closedProvider,
            closed: !provider,
            unusable,
            receivers,
            externalSpeech: readers.length ? (readers as [ExternalSpeech, ...ExternalSpeech[]]) : undefined,
            channels: { ...base.channels, speech: !!readers.length },
            speechTimeoutMs: base.speechTimeoutMs ?? speechTimeoutMs,
            // A model of our own hears for everybody: nothing leaves the server.
            ...(hearing ? { transcribe: undefined } : {}),
            externalTranscription: hearing ? hearing[0]?.mounted.hearing : own ? base.externalTranscription : undefined,
            support: region.phone
              ? { region: region.code, line: { region: region.code, phone: region.phone } }
              : own && base.support
                ? base.support
                : { region: region.code }
          } satisfies Partial<Engine>
        ] as const;
      })
    );
    return (rules = { revision: config.revision, regions, rows: config.regions, replies });
  }
  async function current(revision?: number) {
    if (rules && rules.revision === revision) return rules;
    reading ??= read().finally(() => (reading = undefined));
    const found = await reading;
    // Changed once more while that was read.
    return revision !== undefined && found.revision < revision ? read() : found;
  }
  const at = ({ regions }: Rules, region: string): Partial<Engine> | undefined => {
    // Nothing was ever set up: the settings file is for everybody.
    if (!regions.size) return;
    const own = region === 'unknown' || region === home;
    const found = regions.get(own ? (home ?? region) : region);
    // An account of a region that is not set up is nobody's to answer.
    return found ?? (own ? undefined : { provider: closedProvider, closed: true, support: { region } });
  };

  let trying = false;
  // Somebody in the console waits for the answer.
  async function check() {
    if (trying) return;
    trying = true;
    try {
      const found = await takeProviderCheck(db);
      if (!found) return;
      const settings = managed(found);
      const key = open(found, secret);
      const reason = managedProblem(settings, hosts) ?? (key ? undefined : 'key');
      const result = reason ? { ok: false, code: reason } : await tryOut(settings, key!);
      await finishProviderCheck(db, found.id, result);
    } catch (error) {
      logger.warn('provider_check_failed', { error: errorCode(error) });
    } finally {
      trying = false;
    }
  }

  return {
    // Asked again for every step, so that a change counts from the next message on.
    async of(user: string) {
      const { revision, region } = await regionOf(db, user);
      return at(await current(revision), region);
    },
    // Nobody may be there to notice, and whoever changed the settings file has to know (MOMO-US-412).
    async watch() {
      try {
        const { regions } = await current(await providerRevision(db));
        for (const place of regions.values()) noteUnusable({ ...base, ...place });
      } catch (error) {
        logger.warn('providers_not_watched', { error: errorCode(error) });
      }
    },
    // What each region runs with, for the checks before anyone signs up there.
    async all() {
      const found = await read();
      return found.rows.map(row => ({ ...row, engine: { ...base, ...at(found, row.code) } as Engine }));
    },
    check
  };
}
export type Places = ReturnType<typeof places>;

export async function engineOf(engine: Engine, user: string): Promise<Engine> {
  const own = await engine.places?.of(user);
  // From here on it is settled for this step. The next one asks again.
  return own ? { ...engine, ...own, places: undefined } : engine;
}
// The fixed sentences are recorded with one number in them (MOMO-US-623). Whoever gets another number cannot use them.
export const sharesNotices = (place: Engine, engine: Engine) =>
  place.support?.region === engine.support?.region && place.support?.line?.phone === engine.support?.line?.phone;
