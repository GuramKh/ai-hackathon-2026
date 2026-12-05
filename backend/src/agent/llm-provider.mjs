/**
 * Provider-agnostic LLM entry point (OpenAI, Anthropic, Gemini via native fetch)
 * plus a built-in bilingual (Georgian & English) FinPilot Demo Agent.
 */

import { callAnthropic, callGemini, callOpenAi } from './providers/external.mjs';
import { isGeorgianText, runFinPilotDemoTurn } from './providers/demo-agent.mjs';

export { isGeorgianText, runFinPilotDemoTurn } from './providers/demo-agent.mjs';
export { callAnthropic, callGemini, callOpenAi } from './providers/external.mjs';

const DEFAULT_MODELS = Object.freeze({
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-sonnet-latest',
  gemini: 'gemini-3.5-flash-lite',
  demo: 'finpilot-demo-v1',
});

function hasRealKey(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function resolveLlmProvider({
  provider = process.env.LLM_PROVIDER,
  openaiApiKey = process.env.OPENAI_API_KEY,
  anthropicApiKey = process.env.ANTHROPIC_API_KEY,
  geminiApiKey = process.env.GEMINI_API_KEY,
} = {}) {
  const normalized = typeof provider === 'string' ? provider.trim().toLowerCase() : '';
  if (normalized === 'demo') return 'demo';
  if (normalized === 'openai' && hasRealKey(openaiApiKey)) return 'openai';
  if (normalized === 'anthropic' && hasRealKey(anthropicApiKey)) return 'anthropic';
  if (normalized === 'gemini' && hasRealKey(geminiApiKey)) return 'gemini';

  if (hasRealKey(openaiApiKey)) return 'openai';
  if (hasRealKey(anthropicApiKey)) return 'anthropic';
  if (hasRealKey(geminiApiKey)) return 'gemini';
  return 'demo';
}

export function createLlmProvider({
  provider = process.env.LLM_PROVIDER,
  openaiApiKey = process.env.OPENAI_API_KEY,
  anthropicApiKey = process.env.ANTHROPIC_API_KEY,
  geminiApiKey = process.env.GEMINI_API_KEY,
  model,
  fetchImpl = globalThis.fetch,
} = {}) {
  const resolved = resolveLlmProvider({
    provider,
    openaiApiKey,
    anthropicApiKey,
    geminiApiKey,
  });

  const activeModel =
    model ||
    (resolved === 'openai' && process.env.OPENAI_MODEL) ||
    (resolved === 'anthropic' && process.env.ANTHROPIC_MODEL) ||
    (resolved === 'gemini' && process.env.GEMINI_MODEL) ||
    DEFAULT_MODELS[resolved];

  const withDemoFallback = (providerName, invokeExternal) => async (params) => {
    try {
      return await invokeExternal(params);
    } catch (err) {
      console.warn(
        `[FinPilot] External LLM (${providerName}/${activeModel}) failed (${err?.message || err}); falling back to demo agent.`,
      );
      return runFinPilotDemoTurn(params);
    }
  };

  if (resolved === 'openai') {
    return {
      provider: 'openai',
      model: activeModel,
      nextTurn: withDemoFallback('openai', (params) =>
        callOpenAi({ ...params, apiKey: openaiApiKey, model: activeModel, fetchImpl }),
      ),
    };
  }

  if (resolved === 'anthropic') {
    return {
      provider: 'anthropic',
      model: activeModel,
      nextTurn: withDemoFallback('anthropic', (params) =>
        callAnthropic({ ...params, apiKey: anthropicApiKey, model: activeModel, fetchImpl }),
      ),
    };
  }

  if (resolved === 'gemini') {
    return {
      provider: 'gemini',
      model: activeModel,
      nextTurn: withDemoFallback('gemini', (params) =>
        callGemini({ ...params, apiKey: geminiApiKey, model: activeModel, fetchImpl }),
      ),
    };
  }

  return {
    provider: 'demo',
    model: DEFAULT_MODELS.demo,
    nextTurn: (params) => runFinPilotDemoTurn(params),
  };
}
