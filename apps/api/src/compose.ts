import { randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import { loadPlan, syntheticRegions } from '@meetmomo/momo-admission';
import { isLocalUser, type Database } from '@meetmomo/momo-database';
import type { Config } from './config.js';
import { webhook } from './chat/escalation.js';
import { greet } from './chat/greetings.js';
import { chatRoutes } from './chat/routes.js';
import { mlxSpeakerEmbedding, mlxTranscribe } from './chat/local-voice.js';
import { createEngine, startRunner, type Engine } from './chat/engine.js';
import {
  admitModel,
  createOllamaProvider,
  ollamaIntent,
  openaiProvider,
  personalTiming,
  syntheticProvider
} from '@meetmomo/momo-llm';
import { errorCode, logger } from '@meetmomo/momo-probe/log';

// The composition root. Each profile in the configuration mounts its own engine and routes; nothing below
// reads the environment. Without a profile the API serves only its health and probe endpoints.
export function composeApi(app: Hono, db: Database, config: Config) {
  const runners: ReturnType<typeof startRunner>[] = [];
  const timers: NodeJS.Timeout[] = [];
  const tune = (engine: Engine) => {
    if (config.engine.recheckMs) engine.recheckMs = config.engine.recheckMs;
    if (config.engine.build) engine.build = config.engine.build;
    return engine;
  };

  // Only the developer stack can opt its local and simulated chats into microphone processing.
  function mountVoiceInput(engine: Engine) {
    if (!config.local?.input) return;
    engine.transcribe = mlxTranscribe;
    if (config.local.speakerModel) {
      engine.speakerModel = config.local.speakerModel;
      engine.speakerEmbedding = mlxSpeakerEmbedding;
    }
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
    if (engine.channels.greeting)
      timers.push(
        setInterval(() => {
          for (const id of users.keys())
            void greet(engine, id).catch(error => logger.warn('greeting_failed', { error: errorCode(error) }));
        }, 30000)
      );
    const runner = startRunner(engine);
    runners.push(runner);
    const key = synthetic.sessionKey ?? randomBytes(32).toString('hex');
    app.route('/api/chat', chatRoutes(engine, { key, users, editableAgent: !!config.local }, runner.wake));
  }

  const local = config.local;
  if (local) {
    const ollama = createOllamaProvider(local.ollama);
    const engine = tune(createEngine(db, ollama.provider, isLocalUser));
    mountVoiceInput(engine);
    if (local.speech) {
      engine.localSpeech = local.speech;
      engine.channels.speech = true;
    }
    engine.preferOpenai = local.preferOpenai;
    if (local.intent) {
      const { model, timeoutMs, trial } = local.intent;
      // Accuracy first (D-08): a developer machine may need longer than the deployment budget.
      if (timeoutMs) engine.intentTimeoutMs = timeoutMs;
      // Only a fingerprint that passed MOMO-US-209 (or a declared trial) labels turns. Until the check answers,
      // and whenever it refuses, the accepted rules label every turn.
      void admitModel('intent', ollama.origin, model, { trial }).then(admission => {
        if (admission.use) engine.intent = ollamaIntent(ollama.origin, model, ollama.model);
        logger[admission.use && admission.reason === 'approved' ? 'info' : 'warn']('intent_model', {
          model,
          reason: admission.reason,
          used: admission.use
        });
      });
    }
    if (local.openai)
      try {
        engine.openai = openaiProvider(local.openai);
      } catch {
        logger.warn('openai_config_invalid', { hint: 'check OPENAI_API_KEY, OPENAI_MODEL and OPENAI_BASE_URL' });
      }
    // Pending turns are found through ready_turn_users, which returns identifiers only. A restart does not
    // wait for the account to log in again before its queued turns run.
    const runner = startRunner(engine);
    runners.push(runner);
    const login = { local: true as const, key: randomBytes(32).toString('hex'), warmup: ollama.warmup };
    app.route('/api/local', chatRoutes(engine, login, runner.wake));
  }

  return {
    async stop() {
      for (const timer of timers) clearInterval(timer);
      await Promise.all(runners.map(runner => runner.stop()));
    }
  };
}
