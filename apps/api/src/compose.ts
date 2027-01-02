import { randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import { loadPlan, syntheticRegions } from '@meetmomo/momo-admission';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { apiBase } from '@meetmomo/momo-contract/api';
import { isLocalUser, reportSettings, serverBudget, type Database } from '@meetmomo/momo-database';
import type { Config, OwnStep, SafetyStep } from './config.js';
import { appleAccounts } from './chat/apple.js';
import { pageDuty, webhook } from './chat/escalation.js';
import { startOpenings } from './chat/openings.js';
import { callDesk, type CallDesk } from './voice/call.js';
import { deviceRoom, deviceRoutes } from './voice/devices.js';
import { noticeShelf, noticeTexts } from './voice/notices.js';
import { skillDesk } from './skills/desk.js';
import { demoLibrary } from './skills/library.js';
import { musicRoom } from './skills/music.js';
import { phoneVoice } from './voice/phone.js';
import { restTimer } from './voice/rest.js';
import { chatRoutes, phoneIdleMs, type LoginConfig } from './chat/routes.js';
import { places, speechTimeoutMs } from './chat/places.js';
import { evaluated, regionBlockers } from './chat/signup.js';
import { minimumVersions, phoneRoutes } from './chat/v1.js';
import { hearsWith, mlxSpeakerEmbedding, mlxTranscribe, selfHostedTranscribe } from './chat/local-voice.js';
import { createEngine, serverReach, startRunner, type Engine } from './chat/engine.js';
import {
  admitModel,
  bailianSpeech,
  chatCompletionsProvider,
  chatTranscription,
  createOllamaProvider,
  minimaxSpeech,
  modelLabel,
  ollamaIntent,
  ollamaPicker,
  openaiProvider,
  personalTiming,
  syntheticProvider
} from '@meetmomo/momo-llm';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { publicHalf } from '@meetmomo/momo-probe/secret';

// The model for the two safety steps. Only our own can be loaded ahead of time.
function safetyModel(step: SafetyStep) {
  if ('external' in step) return { provider: chatCompletionsProvider(step.external), warmup: undefined };
  return createOllamaProvider(step.own);
}

// Until the fingerprint passes MOMO-US-209, rules still label every turn and find what was confirmed, unless the operator
// declared a trial. Both models are our own: the list of confirmed things goes nowhere else (MOMO-US-118).
type OwnModels = Pick<NonNullable<Config['local']>, 'intent' | 'recall'>;
function mountUnderstanding(engine: Engine, ollama: OwnStep, { intent, recall }: OwnModels) {
  const mount = (task: 'intent' | 'recall', step: OwnModels['intent'], use: (model: string) => void) => {
    if (!step) return;
    const { model, trial } = step;
    void admitModel(task, ollama.origin, model, { trial }).then(admission => {
      if (admission.use) use(model);
      logger[admission.use && admission.reason === 'approved' ? 'info' : 'warn'](`${task}_model`, {
        model,
        reason: admission.reason,
        used: admission.use
      });
    });
  };
  if (intent?.timeoutMs) engine.intentTimeoutMs = intent.timeoutMs;
  if (recall?.timeoutMs) engine.recallTimeoutMs = recall.timeoutMs;
  mount('intent', intent, model => {
    engine.intent = ollamaIntent(ollama.origin, model, ollama.model, ollama.keepAlive);
  });
  mount('recall', recall, model => {
    engine.recall = ollamaPicker(ollama.origin, model, ollama.model, ollama.keepAlive);
  });
}

// Reading aloud through outside services (MOMO-US-406, 411). A chat works without them, so a missing setting is only
// named. MiniMax comes first: accounts that never picked a voice keep the one they had.
function mountSpeech(engine: Engine, { minimax, aliyun }: NonNullable<Config['server']>['speech']) {
  for (const { missing } of [minimax, aliyun])
    if (missing.length) logger.warn('speech_settings_incomplete', { missing: missing.join(' ') });
  const [first, ...others] = [
    ...(minimax.step ? [minimaxSpeech(minimax.step)] : []),
    ...(aliyun.step ? [bailianSpeech(aliyun.step)] : [])
  ];
  if (!first) return;
  engine.externalSpeech = [first, ...others];
  engine.channels.speech = true;
  engine.speechTimeoutMs = speechTimeoutMs;
}

// What runs, step by step, without a key, a password or anything in an address besides the place it leads to.
const placeOf = (address: string) => {
  const { origin, pathname } = new URL(address);
  return origin + pathname.replace(/\/$/, '');
};
export function serverSettings(server: NonNullable<Config['server']>, build?: string) {
  const { models, checks, intent, recall, transcription, speech, devices, support, oncall, trial, placement } = server;
  const own = models.safety?.own;
  const at = (step?: { baseUrl: string; model?: string }) =>
    step && { ...(step.model ? { model: step.model } : {}), address: placeOf(step.baseUrl) };
  return {
    notice: signupNoticeVersion,
    build: build ?? null,
    steps: {
      reply: at(models.reply),
      safety: checks && own ? { model: own.model, address: placeOf(own.origin) } : null,
      intent: intent && own ? { model: intent.model, address: placeOf(own.origin) } : null,
      recall: recall && own ? { model: recall.model, address: placeOf(own.origin) } : null,
      transcription: !transcription
        ? null
        : 'own' in transcription
          ? { address: placeOf(transcription.own) }
          : at(transcription.external),
      speech_minimax: speech.minimax.step ? at(speech.minimax.step) : null,
      speech_aliyun: speech.aliyun.step ? at(speech.aliyun.step) : null
    },
    trial,
    signup: server.signup,
    apple: !!server.apple,
    devices: devices?.mode ?? 'off',
    region: support?.region ?? null,
    support_checked: support?.line?.checked ?? null,
    oncall_plan: !!loadPlan(oncall.plan),
    // What the console needs to set up services (MOMO-US-511). It can lock a key with this half and not open one.
    country: placement.country ?? null,
    provider_lock: placement.secret ? publicHalf(placement.secret) : null,
    provider_hosts: placement.hosts,
    evaluated: evaluated(server)
  };
}

// The composition root. Each profile in the configuration mounts its own engine and routes; nothing below
// reads the environment. Without a profile the API serves only its health and probe endpoints.
export function composeApi(app: Hono, db: Database, config: Config) {
  const runners: ReturnType<typeof startRunner>[] = [];
  const timers: NodeJS.Timeout[] = [];
  const checks: (() => Promise<void>)[] = [];
  const desks: CallDesk[] = [];
  const tune = (engine: Engine) => {
    if (config.engine.recheckMs) engine.recheckMs = config.engine.recheckMs;
    if (config.engine.build) engine.build = config.engine.build;
    if (config.engine.sampleFolder) engine.sampleFolder = config.engine.sampleFolder;
    return engine;
  };

  // What Momo can do (MOMO-US-701). A new ability is one more entry in this list.
  function mountSkills(engine: Engine, on: boolean) {
    if (!on) return;
    try {
      engine.music = musicRoom(demoLibrary());
      engine.skills = skillDesk([engine.music.skill]);
    } catch (error) {
      // Talking goes on without it.
      logger.warn('skills_off', { reason: 'songs_unreadable', error: errorCode(error) });
    }
  }

  // Only the developer stack can opt its local and simulated chats into microphone processing.
  function mountVoiceInput(engine: Engine) {
    if (!config.local?.input) return;
    engine.transcribe = mlxTranscribe;
    if (config.local.speakerModel) {
      engine.speakerModel = config.local.speakerModel;
      engine.speakerEmbedding = mlxSpeakerEmbedding;
    }
  }

  // One for devices and phones, because an account has one call at a time, whatever it comes in on (MOMO-US-603).
  function voiceDesk(engine: Engine, wake: (user: string, urgent?: boolean) => void, notices?: string) {
    const desk = callDesk(engine, wake);
    desks.push(desk);
    const texts = noticeTexts(engine.support?.region ?? 'unknown', engine.support?.line, !!engine.hosted);
    const shelf = noticeShelf(texts, notices);
    return { desk, shelf, rest: restTimer(engine, shelf) };
  }

  // Xiaozhi devices (MOMO-US-621). A device speaks to people who may not see a screen, so for real accounts the safety
  // checks have to be on (MOMO-US-623). A trial is for invented accounts and says so wherever a device is linked.
  function mountDevices(
    engine: Engine,
    key: string,
    { desk, shelf, rest }: ReturnType<typeof voiceDesk>,
    setup: NonNullable<Config['server']>['devices']
  ) {
    if (!setup) return;
    const trial = setup.mode === 'trial';
    if (!trial && engine.unchecked) {
      logger.warn('devices_closed', { reason: 'safety_checks_off' });
      return;
    }
    if (!hearsWith(engine)) {
      logger.warn('devices_closed', { reason: 'no_transcription' });
      return;
    }
    const room = deviceRoom(engine, { key, origin: setup.origin, trial }, shelf);
    app.route('/', deviceRoutes(engine, room, desk, rest));
    void room.prepare().then(missing => {
      if (missing.length)
        logger.warn('device_notices_missing', {
          missing: missing.map(({ language, id }) => `${language}/${id}`).join(' '),
          hint: 'node apps/api/dist/voice/record.js --list'
        });
      logger[room.open && !trial ? 'info' : 'warn'](room.open ? 'devices_open' : 'devices_closed', {
        mode: setup.mode
      });
    });
    return room;
  }

  // The page keeps its own address. Phones come in through /api/v1 and reach the same handlers (MOMO-US-602).
  function mountChat(
    engine: Engine,
    login: LoginConfig,
    wake: (user: string, urgent?: boolean) => void,
    { devices, notices }: Pick<NonNullable<Config['server']>, 'devices' | 'notices'>
  ) {
    const voice = voiceDesk(engine, wake, notices);
    const chat = chatRoutes(engine, login, wake, mountDevices(engine, login.key, voice, devices));
    app.route('/api/local', chat);
    const minimum = minimumVersions(db);
    const calls = phoneVoice(engine, { key: login.key, idleMs: phoneIdleMs(login), minimum }, voice);
    app.route(apiBase, phoneRoutes(chat, minimum, calls));
  }

  const synthetic = config.synthetic;
  if (synthetic) {
    const configuredUsers = synthetic.admissionProfiles
      ? new Map(
          Object.entries(synthetic.admissionProfiles)
            .filter(([, profile]) => typeof profile.password === 'string')
            .map(([user, profile]) => [user, { password: profile.password!, region: profile.region }])
        )
      : undefined;
    const users =
      configuredUsers ??
      new Map([
        ['synthetic-a', { password: 'local-a', region: syntheticRegions.get('synthetic-a')! }],
        ['synthetic-b', { password: 'local-b', region: syntheticRegions.get('synthetic-b')! }]
      ]);
    const count = synthetic.evaluation === 'review' ? 30 : synthetic.evaluation === 'isolated' ? 10 : 0;
    for (let i = 0; i < count; i++) users.set(`lab-${i}`, { password: `lab-only-${i}`, region: 'unknown' });
    const { admitted } = synthetic;
    const engine = tune(
      createEngine(
        db,
        syntheticProvider(config.mockOrigin),
        user => users.has(user) && (!admitted || admitted().includes(user))
      )
    );
    mountVoiceInput(engine);
    // The safety lead's plan is reread for every case. The rehearsal mounts it with other trust material.
    const plan = synthetic.oncallPlan;
    if (plan) engine.oncall = { plan: () => loadPlan(plan), deliver: webhook };
    engine.channels = { ...synthetic.channels };
    if (config.local?.speech && !synthetic.channels.speech) {
      engine.localSpeech = config.local.speech;
      engine.channels.speech = true;
      engine.speechTimeoutMs = personalTiming.timeoutMs;
    }
    if (engine.channels.greeting) timers.push(startOpenings(engine));
    const runner = startRunner(engine);
    runners.push(runner);
    const key = synthetic.sessionKey ?? randomBytes(32).toString('hex');
    app.route('/api/chat', chatRoutes(engine, { key, users, editableAgent: !!config.local }, runner.wake));
  }

  // Real accounts (MOMO-US-401). No fixture accounts, no simulated receivers and no developer switches.
  const server = config.server;
  if (server) {
    const reply = chatCompletionsProvider(server.models.reply);
    const own = server.models.safety?.own;
    const safety = server.checks && own ? createOllamaProvider(own) : undefined;
    const engine = tune(createEngine(db, reply, isLocalUser));
    if (safety) engine.safety = safety.provider;
    else {
      engine.unchecked = true;
      logger.warn('safety_checks_off', { hint: 'MOMO_SAFETY_PROVIDER=local turns them on' });
    }
    engine.hosted = true;
    Object.assign(engine, serverReach);
    engine.oncall = { plan: () => loadPlan(server.oncall.plan), deliver: pageDuty(server.oncall.key) };
    engine.budget = serverBudget;
    if (own) mountUnderstanding(engine, own, server);
    mountSpeech(engine, server.speech);
    engine.channels.greeting = server.speakFirst;
    const { transcription } = server;
    if (transcription && 'own' in transcription) engine.transcribe = selfHostedTranscribe(transcription.own);
    else if (transcription) engine.externalTranscription = chatTranscription(transcription.external);
    if (server.support)
      engine.support = {
        region: server.support.region,
        ...(server.support.line ? { line: { region: server.support.region, phone: server.support.line.phone } } : {})
      };
    logger.info('server_profile', {
      reply: modelLabel(reply),
      safety: safety ? modelLabel(safety.provider) : 'off',
      transcription: engine.externalTranscription?.config ?? (engine.transcribe ? 'own' : 'off'),
      speakFirst: server.speakFirst,
      region: server.support?.region,
      // When someone last checked the number that is shown. Without one, only general advice is given.
      supportChecked: server.support?.line?.checked
    });
    // For the console, which has no other way to know what this program runs with (MOMO-US-507). Which notice counts as
    // agreed to comes from here too, so the program is not ready before it has said so once.
    let reported = '';
    const report = async () => {
      // Not all of it is settings: an evaluation can be added while this runs.
      const settings = serverSettings(server, config.engine.build);
      const text = JSON.stringify(settings);
      if (reported === text) return;
      await reportSettings(db, settings);
      reported = text;
    };
    void report().catch(error => logger.warn('settings_not_reported', { error: errorCode(error) }));
    checks.push(report);
    // What the console sets up for the regions goes before all of the above (MOMO-US-414).
    const regions = places(db, engine, server.placement);
    engine.places = regions;
    timers.push(setInterval(() => void regions.check(), 1500));
    timers.push(setInterval(() => void regions.watch(), 30_000));
    if (server.speakFirst) timers.push(startOpenings(engine));
    const runner = startRunner(engine);
    runners.push(runner);
    mountSkills(engine, server.skills);
    const { key, idleMs, maxMs } = server.session;
    if (safety) {
      const { warmup, modelStatus, keepLoaded } = safety;
      void warmup();
      if (own?.keepAlive === -1) timers.push(setInterval(() => void keepLoaded(), 30_000));
      // An Ollama that is down leaves the chat with its fixed notices. A different model must not start serving.
      checks.push(async () => {
        if ((await modelStatus()).state === 'missing') throw new Error('unexpected safety model');
      });
    }
    const warmup = safety?.warmup;
    // Asked for every signup: the roster, the backup and the evaluation can go missing while this runs (MOMO-US-206).
    const ready = async () => {
      const found = await regionBlockers(server, regions);
      return new Set([...found].filter(([, gaps]) => !gaps.length).map(([region]) => region));
    };
    // Open to anyone asks for none of them (D-41). Whoever comes in that way belongs to the server's own region.
    const anyone = server.signup === 'open';
    if (anyone) logger.warn('signup_for_anyone', { hint: 'remove MOMO_SIGNUP=open before launch' });
    const signup = anyone ? 'anyone' : ready;
    const apple = server.apple && appleAccounts(server.apple);
    mountChat(
      engine,
      { local: true, key, warmup, server: { idleMs, maxMs, signup, apple, filing: server.filing } },
      runner.wake,
      server
    );
  }

  const local = config.local;
  if (local) {
    const ollama = createOllamaProvider(local.ollama);
    // An outside reply model leaves the checks on this machine unless they are configured too (MOMO-US-408).
    const { models } = local;
    const reply = models.reply ? chatCompletionsProvider(models.reply) : ollama.provider;
    const safety = models.safety ? safetyModel(models.safety) : ollama;
    const engine = tune(createEngine(db, reply, isLocalUser));
    if (models.reply || models.safety) {
      engine.safety = safety.provider;
      logger.info('model_steps', { reply: modelLabel(reply), safety: modelLabel(safety.provider) });
    }
    mountVoiceInput(engine);
    if (local.speech) {
      engine.localSpeech = local.speech;
      engine.channels.speech = true;
    }
    mountSpeech(engine, local.externalSpeech);
    engine.channels.greeting = local.speakFirst;
    if (local.speakFirst) timers.push(startOpenings(engine));
    engine.preferOpenai = local.preferOpenai;
    mountUnderstanding(engine, local.ollama, local);
    if (local.openai)
      try {
        engine.openai = openaiProvider(local.openai);
      } catch {
        logger.warn('openai_config_invalid', { hint: 'check OPENAI_API_KEY, OPENAI_MODEL and OPENAI_BASE_URL' });
      }
    mountSkills(engine, local.skills);
    // Pending turns are found through waiting_turn_users, which tells who and nothing of what they wrote. A restart does not
    // wait for the account to log in again before its queued turns run.
    const runner = startRunner(engine);
    runners.push(runner);
    // Every step that runs on Ollama is worth loading early: the input check gives up long before a cold start ends.
    const own = [...new Set([...(models.reply ? [] : [ollama]), safety])].flatMap(model => model.warmup ?? []);
    const warmup = own.length ? async () => void (await Promise.all(own.map(load => load()))) : undefined;
    const login = { local: true as const, key: local.sessionKey ?? randomBytes(32).toString('hex'), warmup };
    mountChat(engine, login, runner.wake, local);
  }

  return {
    async ready() {
      for (const check of checks) await check();
    },
    async stop() {
      for (const timer of timers) clearInterval(timer);
      for (const desk of desks) desk.stop();
      await Promise.all(runners.map(runner => runner.stop()));
    }
  };
}
