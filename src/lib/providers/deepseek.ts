import { getEnvVar } from "@/lib/cf-env";
import { generateJsonCompat, type CompatConfig } from "./openai";

function getDeepSeekConfig(): CompatConfig {
  return {
    name: "DeepSeek",
    circuitKey: "deepseek",
    baseUrl: getEnvVar("DEEPSEEK_BASE_URL") || "https://api.deepseek.com/v1",
    apiKey: getEnvVar("DEEPSEEK_API_KEY"),
    models: [...new Set([getEnvVar("DEEPSEEK_MODEL") || "deepseek-chat", "deepseek-chat"])],
  };
}

export async function generateDeepSeekJson<T>(
  systemPrompt: string,
  userPrompt: string
): Promise<T> {
  return generateJsonCompat<T>(systemPrompt, userPrompt, getDeepSeekConfig());
}
