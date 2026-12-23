// Model adapters behind one Provider interface: synthetic receivers, a local Ollama model, an OpenAI-compatible
// endpoint and any Chat Completions service, plus the optional local intent classifier, reading aloud and transcription.
export * from './approval.js';
export * from './chat-completions.js';
export * from './companion.js';
export * from './endpoint.js';
export * from './extract.js';
export * from './intent.js';
export * from './minimax.js';
export { readKeepAlive, type KeepAlive } from './ollama-chat.js';
export * from './ollama.js';
export * from './openai.js';
export * from './provider.js';
export * from './transcription.js';
