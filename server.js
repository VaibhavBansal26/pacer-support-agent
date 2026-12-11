import "dotenv/config";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { AgentforceSession, agentforceConfigured } from "./src/agentforce.js";

const app = express();
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(import.meta.dirname, "public")));

const MODE = (process.env.AGENT_MODE || (agentforceConfigured() ? "agentforce" : "local")).toLowerCase();
if (MODE === "agentforce" && !agentforceConfigured()) {
  console.error("AGENT_MODE=agentforce but SF_MY_DOMAIN_URL / SF_CONSUMER_KEY / SF_CONSUMER_SECRET / SF_AGENT_ID are not all set.");
  process.exit(1);
}
const { LocalAgentSession } = MODE === "local" ? await import("./src/local/agent.js") : {};

const sessions = new Map(); // id -> { session, lastUsed }
const IDLE_MS = 30 * 60 * 1000;
setInterval(() => {
  for (const [id, s] of sessions) if (Date.now() - s.lastUsed > IDLE_MS) { s.session.end?.(); sessions.delete(id); }
}, 60 * 1000).unref();

app.get("/api/config", (_req, res) => res.json({ mode: MODE }));

app.get("/api/products", (_req, res) => {
  res.json(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "data/products.json"), "utf8")));
});

app.post("/api/session", async (_req, res) => {
  try {
    const session = MODE === "agentforce" ? await new AgentforceSession().start() : new LocalAgentSession();
    sessions.set(session.id, { session, lastUsed: Date.now() });
    res.json({ sessionId: session.id, welcome: session.welcome(), mode: MODE });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "Could not start a chat session." });
  }
});

app.post("/api/session/:id/messages", async (req, res) => {
  const entry = sessions.get(req.params.id);
  if (!entry) return res.status(404).json({ error: "Session expired. Start a new chat." });
  const text = String(req.body?.text ?? "").trim().slice(0, 2000);
  if (!text) return res.status(400).json({ error: "Empty message." });
  if (entry.busy) return res.status(409).json({ error: "Still answering the last message." });
  entry.busy = true;
  entry.lastUsed = Date.now();
  try {
    res.json(await entry.session.send(text));
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "The assistant had a problem answering. Please try again." });
  } finally {
    entry.busy = false;
  }
});

app.delete("/api/session/:id", async (req, res) => {
  const entry = sessions.get(req.params.id);
  if (entry) { await entry.session.end?.(); sessions.delete(req.params.id); }
  res.status(204).end();
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => console.log(`Pacer Shoes running at http://localhost:${PORT} (agent mode: ${MODE})`));
