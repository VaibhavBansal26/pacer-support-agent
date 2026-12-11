// Salesforce Agentforce Agent API client.
// Docs: https://developer.salesforce.com/docs/ai/agentforce/guide/agent-api-get-started.html
// Flow: OAuth client-credentials token -> start session -> send messages -> end session.
import crypto from "node:crypto";

const API_BASE = "https://api.salesforce.com/einstein/ai-agent/v1";

export function agentforceConfigured(env = process.env) {
  return Boolean(env.SF_MY_DOMAIN_URL && env.SF_CONSUMER_KEY && env.SF_CONSUMER_SECRET && env.SF_AGENT_ID);
}

function domain(env) {
  return env.SF_MY_DOMAIN_URL.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

let cachedToken = null; // { token, expiresAt }

async function getToken(env) {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.token;
  const res = await fetch(`https://${domain(env)}/services/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: env.SF_CONSUMER_KEY, client_secret: env.SF_CONSUMER_SECRET }),
  });
  if (!res.ok) throw new Error(`Salesforce token request failed (${res.status}): ${await res.text()}`);
  const data = await res.json();
  // Client-credential tokens last as long as the org's session timeout; refresh well before.
  cachedToken = { token: data.access_token, expiresAt: Date.now() + 25 * 60 * 1000 };
  return cachedToken.token;
}

async function call(env, method, url, body, extraHeaders = {}) {
  const token = await getToken(env);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json", ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) cachedToken = null;
  if (!res.ok) throw new Error(`Agent API ${method} ${url} failed (${res.status}): ${await res.text()}`);
  return res.status === 204 ? {} : res.json();
}

function textFrom(messages = []) {
  return messages
    .map((m) => m.message || m.text || "")
    .filter(Boolean)
    .join("\n\n");
}

export class AgentforceSession {
  constructor(env = process.env) {
    this.env = env;
    this.id = null;
    this.sequenceId = 0;
    this.greeting = "";
  }

  async start() {
    const data = await call(this.env, "POST", `${API_BASE}/agents/${this.env.SF_AGENT_ID}/sessions`, {
      externalSessionKey: crypto.randomUUID(),
      instanceConfig: { endpoint: `https://${domain(this.env)}` },
      streamingCapabilities: { chunkTypes: ["Text"] },
      bypassUser: true,
    });
    this.id = data.sessionId;
    this.greeting = textFrom(data.messages);
    return this;
  }

  welcome() {
    return this.greeting || "Hi! How can I help you today?";
  }

  async send(text) {
    this.sequenceId += 1;
    const data = await call(this.env, "POST", `${API_BASE}/sessions/${this.id}/messages`, {
      message: { sequenceId: this.sequenceId, type: "Text", text },
      variables: [],
    });
    // Agentforce does routing server-side; the reply carries no topic, so trace is empty.
    return { reply: textFrom(data.messages) || "(no response)", topic: null, topicLabel: "Agentforce", trace: null };
  }

  async end() {
    if (!this.id) return;
    await call(this.env, "DELETE", `${API_BASE}/sessions/${this.id}`, null, { "x-session-end-reason": "UserRequest" }).catch(() => {});
  }
}
