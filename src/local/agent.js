// A support agent session: route each message to a topic, then run that topic
// with only its own instructions and actions in context.
import crypto from "node:crypto";
import { TOPICS } from "./topics.js";
import { ACTIONS } from "./actions.js";
import { routeMessage } from "./router.js";
import { callClaude, textOf } from "./claude.js";

const MAX_STEPS = 6;
const WELCOME = "Hi, I'm Pacer, your Pacer Shoes assistant. I can answer shipping and returns questions, check an order, or file a warranty claim. How can I help?";

export class LocalAgentSession {
  constructor() {
    this.id = crypto.randomUUID();
    this.topic = null;
    // Plain-text history shared across topics. Tool calls from earlier turns are kept
    // as short action logs so a new topic still knows what was looked up.
    this.history = [];
  }

  welcome() {
    return WELCOME;
  }

  toMessages() {
    const out = [];
    for (const h of this.history) {
      if (h.kind === "action_log") {
        // Mid-conversation system message: operator-side facts, placed between the
        // user turn and the agent reply it produced.
        out.push({ role: "system", content: `Action results from this turn (not visible to the customer):\n${h.text}` });
      } else {
        out.push({ role: h.role, content: h.text });
      }
    }
    return out;
  }

  async send(message) {
    const trace = { route: null, actions: [] };
    const route = await routeMessage({ history: this.history, message, currentTopic: this.topic });
    trace.route = { ...route, from: this.topic };
    this.topic = route.topic;
    const topic = TOPICS[route.topic];

    const system = topic.instructions.replace("{{today}}", new Date().toISOString().slice(0, 10));
    const tools = topic.actions.map((a) => ACTIONS[a].definition);
    const messages = [...this.toMessages(), { role: "user", content: message }];

    let reply = "";
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await callClaude({
        system,
        ...(tools.length ? { tools } : {}),
        output_config: { effort: "medium" },
        messages,
      });
      if (res.stop_reason === "refusal") {
        reply = "Sorry, I can't help with that. I can help with shipping and returns questions, order status, and warranty claims.";
        break;
      }
      messages.push({ role: "assistant", content: res.content });
      const calls = res.content.filter((b) => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || calls.length === 0) {
        reply = textOf(res);
        break;
      }
      const results = await Promise.all(
        calls.map(async (call) => {
          // Only the active topic's actions can run, whatever the model asks for.
          const action = topic.actions.includes(call.name) ? ACTIONS[call.name] : null;
          let output;
          let isError = false;
          try {
            output = action ? await action.run(call.input) : { error: `Action ${call.name} is not available in this topic.` };
            isError = !action;
          } catch (err) {
            output = { error: err.message };
            isError = true;
          }
          trace.actions.push({ name: call.name, input: call.input, output });
          return { type: "tool_result", tool_use_id: call.id, content: JSON.stringify(output), ...(isError ? { is_error: true } : {}) };
        })
      );
      messages.push({ role: "user", content: results });
    }
    if (!reply) reply = "Sorry, I got stuck on that one. Could you rephrase, or would you like me to connect you with a person?";

    this.history.push({ role: "user", text: message });
    if (trace.actions.length) {
      this.history.push({
        kind: "action_log",
        text: trace.actions.map((a) => `${a.name}(${JSON.stringify(a.input)}) -> ${JSON.stringify(a.output)}`).join("\n"),
      });
    }
    this.history.push({ role: "assistant", text: reply });
    return { reply, topic: route.topic, topicLabel: topic.label, trace };
  }
}
