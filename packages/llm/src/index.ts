// Model adapters behind one Provider interface: synthetic receivers, a local Ollama model and an
// OpenAI-compatible endpoint, plus the optional local intent classifier.
export * from './approval.js';
export * from './companion.js';
export * from './extract.js';
export * from './intent.js';
export * from './ollama.js';
export * from './openai.js';
export * from './provider.js';
