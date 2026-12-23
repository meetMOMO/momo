import { useEffect, useState } from 'react';
import { api, localChat } from './chat-api';
import { serverBuild } from './server-build';
import { uiText, type UiLanguage } from './i18n';
import type { ModelOption, ModelResponse } from '@meetmomo/momo-contract';

type Model = ModelOption;
type Provider = ModelOption['provider'];
const storageKey = 'momo.chat.provider';
// The simulated chat has no model status, and a server chooses the model itself (MOMO-US-408).
export const hasModelStatus = localChat && !serverBuild;
const labels = { ollama: 'localModel', openai: 'openaiModel', external: 'externalModel' } as const;
export const modelLabel = (language: UiLanguage, option: Model) =>
  uiText(language, labels[option.provider], { model: option.model });

function isProvider(value: unknown): value is Provider {
  return value === 'ollama' || value === 'openai' || value === 'external';
}
function readPreference() {
  if (!hasModelStatus) return;
  try {
    const value = window.localStorage.getItem(storageKey);
    if (isProvider(value)) return value;
  } catch {
    // Storage may be blocked. Selection still works in this tab.
  }
}
function validModel(option: Model) {
  return (
    isProvider(option?.provider) &&
    typeof option.model === 'string' &&
    option.model.trim() !== '' &&
    ['ready', 'missing', 'offline'].includes(option.state)
  );
}
export function parseModels(response: ModelResponse) {
  if (response.state === 'unconfigured') return { primary: undefined, options: [] };
  const { provider = 'ollama', model, state, options } = response;
  // Older servers only return the default model, sometimes without a provider.
  const choices = (Array.isArray(options) && options.length ? options : [{ provider, model, state }]).filter(
    validModel
  );
  const hasRemote = choices.some(option => option.provider !== 'ollama');
  const visible = choices.filter(option => !hasRemote || option.provider !== 'ollama' || option.state === 'ready');
  const primary = visible.find(option => option.provider === provider) ?? visible[0];
  return primary ? { primary, options: visible } : null;
}

export function useLocalModel() {
  const [preference, setPreference] = useState(readPreference);
  const [models, setModels] = useState<ReturnType<typeof parseModels>>();
  const [checkId, bump] = useState(0);
  useEffect(() => {
    if (!hasModelStatus) return;
    const controller = new AbortController();
    async function check() {
      const status = await api<ModelResponse>(
        '/model',
        'GET',
        undefined,
        AbortSignal.any([controller.signal, AbortSignal.timeout(4000)])
      )
        .then(parseModels)
        .catch(() => null);
      if (!controller.signal.aborted) setModels(status);
    }
    void check();
    const timer = setInterval(check, 5000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [checkId]);
  function recheck() {
    setModels(undefined);
    bump(value => value + 1);
  }
  function select(provider: string) {
    if (!isProvider(provider) || !models?.options.some(option => option.provider === provider)) return;
    setPreference(provider);
    try {
      window.localStorage.setItem(storageKey, provider);
    } catch {
      // Keep the in-memory preference.
    }
  }
  // A missing preference tracks the server default. Never persist a fallback or a model name.
  const selected = models && (models.options.find(option => option.provider === preference) ?? models.primary);
  return { selected, options: models?.options ?? [], unconfigured: models?.options.length === 0, select, recheck };
}
export type ModelSelection = ReturnType<typeof useLocalModel>;

export function ModelPicker({ models, language }: { models: ModelSelection; language: UiLanguage }) {
  const { selected, options, select } = models;
  if (!selected) {
    const status = models.unconfigured ? 'openaiUnconfigured' : selected === null ? 'modelRetrying' : 'modelConnecting';
    return (
      <span className="model-picker" role="status">
        {uiText(language, status)}
      </span>
    );
  }
  const label = (option: Model) => modelLabel(language, option);
  const errors = {
    ollama: { missing: 'modelMissing', offline: 'modelOffline' },
    openai: { missing: 'openaiMissing', offline: 'openaiOffline' },
    external: { missing: 'openaiMissing', offline: 'externalOffline' }
  } as const;
  return (
    <span className="model-picker" data-state={selected.state}>
      {options.length === 1 ? (
        <span role="status">
          {selected.provider === 'ollama' && selected.state === 'ready'
            ? uiText(language, 'localModelRunning', { model: selected.model })
            : label(selected)}
        </span>
      ) : (
        <select
          className="ui-select"
          aria-label={uiText(language, 'chatModel')}
          title={label(selected)}
          value={selected.provider}
          onChange={event => select(event.target.value)}
        >
          {options.map(option => (
            <option key={option.provider} value={option.provider}>
              {label(option)}
            </option>
          ))}
        </select>
      )}
      {selected.state !== 'ready' && (
        <small role="status">
          {uiText(language, errors[selected.provider][selected.state], { model: selected.model })}
        </small>
      )}
    </span>
  );
}
