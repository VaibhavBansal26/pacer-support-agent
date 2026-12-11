// One place that talks to Claude. Refusal fallbacks are on: if the main model
// declines a request, the API re-runs it on a fallback model inside the same call.
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
let client;

export function getClient() {
  client ??= new Anthropic();
  return client;
}

export async function callClaude(params) {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    ...params,
  });
  return response;
}

export function textOf(response) {
  return response.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}
