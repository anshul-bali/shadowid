import {
  assertCircuitClosed,
  recordProviderFailure,
  recordProviderSuccess,
} from "./circuit-breaker";
import { getEnvVar } from "@/lib/cf-env";
import { generateDeepSeekJson } from "./deepseek";
import { generateJson as generateOpenAI } from "./openai";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export class GoogleAIError extends Error {}

interface Part {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType: string; data: string };
}

function getModels(): string[] {
  return [
    ...new Set([
      getEnvVar("GOOGLE_AI_MODEL") || "gemini-3.7-flash",
      "gemini-3.8-flash",
      "gemini-3.7-flash",
      "gemini-3.6-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
    ]),
  ];
}

async function generateGeminiRaw(
  systemInstruction: string,
  userText: string,
  image?: { base64: string; mimeType: string },
  jsonMode = true
): Promise<string> {
  const apiKey = getEnvVar("GOOGLE_AI_API_KEY");
  if (!apiKey) throw new GoogleAIError("GOOGLE_AI_API_KEY is not configured on the server");
  assertCircuitClosed("google-ai");

  const parts: Part[] = [];
  if (image) parts.push({ inlineData: { mimeType: image.mimeType, data: image.base64 } });
  parts.push({ text: userText });

  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: "user", parts }],
    ...(jsonMode
      ? { generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 3000 } }
      : { generationConfig: { temperature: 0.4, maxOutputTokens: 3000 } }),
  });

  let lastError = "";
  for (const model of getModels()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 1200));
      const res = await fetch(`${BASE}/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: payload,
        signal: AbortSignal.timeout(45_000),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        lastError = `Google AI request failed on ${model} (HTTP ${res.status}): ${body.slice(0, 250)}`;
        if (res.status === 401 || res.status === 403) {
          recordProviderFailure("google-ai", 2, 120_000);
          throw new GoogleAIError(lastError);
        }
        if (res.status === 404) break;
        if (res.status === 429 || res.status === 503) continue;
        recordProviderFailure("google-ai");
        throw new GoogleAIError(lastError);
      }

      const data = (await res.json()) as {
        candidates?: { content?: { parts?: Part[] } }[];
      };
      const text = (data.candidates?.[0]?.content?.parts ?? [])
        .filter((p) => !p.thought && p.text)
        .map((p) => p.text)
        .join("");
      if (!text) {
        lastError = `${model}: empty response`;
        break;
      }
      recordProviderSuccess("google-ai");
      return text;
    }
  }
  recordProviderFailure("google-ai");
  throw new GoogleAIError(lastError || "Google AI request failed after retries");
}

function parseJsonResponse<T>(text: string, label: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    const match = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (!match) throw new GoogleAIError(`${label} response was not valid JSON`);
    return JSON.parse(match[0]) as T;
  }
}

export async function generateGeminiOnlyJson<T>(
  systemInstruction: string,
  userText: string
): Promise<T> {
  const text = await generateGeminiRaw(systemInstruction, userText);
  return parseJsonResponse<T>(text, "Google AI");
}

export type ProviderId = "google-ai" | "deepseek" | "openai";

function getFallbackOrder(defaultOrder: ProviderId[]): ProviderId[] {
  const raw = getEnvVar("AI_FALLBACK_ORDER");
  if (!raw) return defaultOrder;
  const parsed = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is ProviderId => s === "google-ai" || s === "deepseek" || s === "openai");
  return parsed.length > 0 ? [...new Set(parsed)] : defaultOrder;
}

export async function runWithFallbackChain<T>(
  systemInstruction: string,
  userText: string,
  defaultOrder: ProviderId[] = ["google-ai", "deepseek", "openai"]
): Promise<T> {
  const order = getFallbackOrder(defaultOrder);
  const errors: string[] = [];
  for (const provider of order) {
    try {
      if (provider === "google-ai") {
        return await generateGeminiOnlyJson<T>(systemInstruction, userText);
      }
      if (provider === "deepseek") {
        return await generateDeepSeekJson<T>(systemInstruction, userText);
      }
      return await generateOpenAI<T>(systemInstruction, userText);
    } catch (err) {
      errors.push(`${provider}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new GoogleAIError(`All AI providers failed (${errors.join(" | ").slice(0, 450)})`);
}

export async function generateJson<T>(systemInstruction: string, userText: string): Promise<T> {
  return runWithFallbackChain<T>(systemInstruction, userText, ["google-ai", "deepseek", "openai"]);
}

export async function generateVisionJson<T>(
  systemInstruction: string,
  userText: string,
  imageBase64: string,
  mimeType: string
): Promise<T> {
  const text = await generateGeminiRaw(systemInstruction, userText, {
    base64: imageBase64,
    mimeType,
  });
  return parseJsonResponse<T>(text, "Google AI vision");
}
