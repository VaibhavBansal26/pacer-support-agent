// The router plays the part of Agentforce's Atlas Reasoning Engine: it reads only
// the topic scope descriptions (not their instructions or actions) and picks one.
import { TOPICS } from "./topics.js";
import { callClaude, textOf } from "./claude.js";

const ROUTE_SCHEMA = {
  type: "object",
  properties: {
    topic: { type: "string", enum: Object.keys(TOPICS) },
    reason: { type: "string" },
  },
  required: ["topic", "reason"],
  additionalProperties: false,
};

export async function routeMessage({ history, message, currentTopic }) {
  const topicList = Object.entries(TOPICS)
    .map(([id, t]) => `- ${id}: ${t.scope}`)
    .join("\n");
  const recent = history
    .filter((m) => m.kind !== "action_log")
    .slice(-6)
    .map((m) => `${m.role === "user" ? "Customer" : "Agent"}: ${m.text}`)
    .join("\n");

  const prompt = `You route customer messages for an online shoe store's support agent to exactly one topic.

Topics:
${topicList}

Current topic: ${currentTopic ?? "none"}
If the customer is answering a question the agent just asked (an order number, an email, a date, "yes"), keep the current topic.
Switch topics only when the customer's new message is clearly about something else.

Recent conversation:
${recent || "(start of conversation)"}

New customer message: ${message}`;

  const res = await callClaude({
    max_tokens: 1000,
    output_config: { effort: "low", format: { type: "json_schema", schema: ROUTE_SCHEMA } },
    messages: [{ role: "user", content: prompt }],
  });
  if (res.stop_reason === "refusal") return { topic: "off_topic", reason: "Request declined by safety classifier." };
  try {
    const parsed = JSON.parse(textOf(res));
    if (TOPICS[parsed.topic]) return parsed;
  } catch { /* fall through */ }
  return { topic: currentTopic ?? "off_topic", reason: "Router output unreadable; kept current topic." };
}
