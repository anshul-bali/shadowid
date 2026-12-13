import { generateJsonCompat, type CompatConfig } from "./openai";

function getDeepSeekConfig(): CompatConfig {
  return {
    name: "DeepSeek",
    circuitKey: "deepseek",
    baseUrl: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com/v1",
    apiKey: process.env.DEEPSEEK_API_KEY,
    models: [...new Set([process.env.DEEPSEEK_MODEL || "deepseek-chat", "deepseek-chat"])],
  };
}

export async function generateDeepSeekJson<T>(
  systemPrompt: string,
  userPrompt: string
): Promise<T> {
  return generateJsonCompat<T>(systemPrompt, userPrompt, getDeepSeekConfig());
}
