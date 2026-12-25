import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { createGroq } from "@ai-sdk/groq";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import type { LanguageModel } from "ai";

/** One model the agent can use. Prices are US dollars per million tokens, which is also millionths of a dollar per token. */
export type Candidate = { provider: string; modelId: string; model: LanguageModel; inputPrice: number; outputPrice: number };

/** Only providers with settings are offered. Order matters: the first is the primary (AI_PROVIDER_ARCHITECTURE.md). */
export function candidatesFromEnv(env: NodeJS.ProcessEnv): Candidate[] {
  const set = (name: string, fallback = "") => env[name]?.trim() || fallback;
  const candidates: Candidate[] = [];
  const bearer = set("AWS_BEARER_TOKEN_BEDROCK");
  const profile = set("AWS_PROFILE");
  if (bearer || profile || (set("AWS_ACCESS_KEY_ID") && set("AWS_SECRET_ACCESS_KEY"))) {
    const modelId = set("BEDROCK_PRIMARY_MODEL", "global.amazon.nova-2-lite-v1:0");
    const bedrock = createAmazonBedrock({
      region: set("AWS_REGION", "ap-south-1"),
      ...(bearer ? { apiKey: bearer } : { credentialProvider: fromNodeProviderChain(profile ? { profile } : {}) }),
    });
    candidates.push({ provider: "bedrock", modelId, model: bedrock(modelId), inputPrice: 0.35, outputPrice: 2.95 });
  }
  const groqKey = set("GROQ_API_KEY");
  if (groqKey) {
    const modelId = set("GROQ_FALLBACK_MODEL", "openai/gpt-oss-120b");
    candidates.push({ provider: "groq", modelId, model: createGroq({ apiKey: groqKey })(modelId), inputPrice: 0.33, outputPrice: 0.71 });
  }
  return candidates;
}
