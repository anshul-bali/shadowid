import OpenAI from "openai";
import {
  assertCircuitClosed,
  recordProviderFailure,
  recordProviderSuccess,
} from "./circuit-breaker";

export class OpenAIProviderError extends Error {}

export interface CompatConfig {
  name: string;
  circuitKey: string;
  baseUrl: string;
  apiKey: string | undefined;
  models: string[];
  temperature?: number;
  maxTokens?: number;
}

function parseJson<T>(text: string, name: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    const match = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (!match) throw new OpenAIProviderError(`${name} response was not valid JSON`);
    return JSON.parse(match[0]) as T;
  }
}

export async function generateJsonCompat<T>(
  systemPrompt: string,
  userPrompt: string,
  config: CompatConfig
): Promise<T> {
  if (!config.apiKey) {
    throw new OpenAIProviderError(`${config.name} API key is not configured on the server`);
  }
  assertCircuitClosed(config.circuitKey);

  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    timeout: 45_000,
    maxRetries: 0,
  });

  let lastError = "";
  for (const model of config.models) {
    try {
      const completion = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
        temperature: config.temperature ?? 0.3,
        max_tokens: config.maxTokens ?? 3000,
      });
      const text = completion.choices[0]?.message?.content;
      if (!text) {
        lastError = `${model}: empty response`;
        continue;
      }
      recordProviderSuccess(config.circuitKey);
      return parseJson<T>(text, config.name);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      lastError = err instanceof Error ? err.message : String(err);
      if (status === 401 || status === 403) {
        recordProviderFailure(config.circuitKey, 2, 120_000);
        throw new OpenAIProviderError(`${config.name} authentication error (HTTP ${status})`);
      }
      continue;
    }
  }
  recordProviderFailure(config.circuitKey);
  throw new OpenAIProviderError(`${config.name} request failed: ${lastError}`.slice(0, 500));
}

function getGroqConfig(): CompatConfig {
  return {
    name: "Groq",
    circuitKey: "openai",
    baseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
    apiKey: process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY,
    models: [
      ...new Set([
        process.env.OPENAI_MODEL || "openai/gpt-oss-120b",
        "openai/gpt-oss-120b",
        "qwen/qwen3.8-27b",
        "openai/gpt-oss-20b",
      ]),
    ],
  };
}

export async function generateJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
  return generateJsonCompat<T>(systemPrompt, userPrompt, getGroqConfig());
}
