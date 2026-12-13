import { runWithFallbackChain } from "./google-ai";

export async function explainJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
  return runWithFallbackChain<T>(systemPrompt, userPrompt, ["openai", "deepseek", "google-ai"]);
}
