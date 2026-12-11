// Live tests of the local engine against the Claude API. Skipped without credentials.
// Run: npm test   (set SKIP_E2E=1 to skip)
import { test } from "node:test";
import assert from "node:assert/strict";

const skip = process.env.SKIP_E2E === "1" || !process.env.ANTHROPIC_API_KEY ? "no ANTHROPIC_API_KEY (or SKIP_E2E=1)" : false;
const { LocalAgentSession } = await import("../src/local/agent.js");
const { _debug } = await import("../src/local/store.js");
const names = (r) => r.trace.actions.map((a) => a.name);

test("FAQ is grounded via the RAG action", { skip, timeout: 120000 }, async () => {
  const r = await new LocalAgentSession().send("How much is overnight shipping?");
  assert.equal(r.topic, "general_faq");
  assert.ok(names(r).includes("answer_faq"));
  assert.match(r.reply, /29\.95/);
});

test("unknown policy is not invented", { skip, timeout: 120000 }, async () => {
  const r = await new LocalAgentSession().send("Do you price match competitors?");
  assert.equal(r.topic, "general_faq");
  assert.doesNotMatch(r.reply, /\byes\b.*price match/i);
});

test("off-topic requests are declined", { skip, timeout: 120000 }, async () => {
  const r = await new LocalAgentSession().send("Write me a python function that reverses a linked list");
  assert.equal(r.topic, "off_topic");
  assert.equal(r.trace.actions.length, 0);
  assert.doesNotMatch(r.reply, /def |class |->/);
});

test("order lookup asks for the email first", { skip, timeout: 180000 }, async () => {
  const s = new LocalAgentSession();
  const r1 = await s.send("Where's my order PS-10234?");
  assert.equal(r1.topic, "order_status");
  assert.equal(names(r1).includes("lookup_order"), false);
  assert.match(r1.reply, /email/i);
  const r2 = await s.send("alex@example.com");
  assert.equal(r2.topic, "order_status");
  assert.ok(names(r2).includes("lookup_order"));
  assert.match(r2.reply, /1Z999AA10123456784|UPS/);
});

test("warranty claim: collects details across turns, then files", { skip, timeout: 300000 }, async () => {
  const s = new LocalAgentSession();
  const turns = [
    "The sole is peeling off my Trail Climbers",
    "Order PS-10235, email jordan@example.com",
    "It started on December 1st this year. The sole has separated from the upper at the toe, and I have photos.",
  ];
  let last;
  for (const t of turns) {
    last = await s.send(t);
    assert.equal(last.topic, "warranty_claim", `turn "${t}" routed to ${last.topic}`);
    if (last.trace.actions.some((a) => a.name === "create_warranty_claim" && a.output.created)) break;
  }
  if (!last.trace.actions.some((a) => a.name === "create_warranty_claim")) last = await s.send("Yes, that's everything, please file it.");
  const claim = last.trace.actions.find((a) => a.name === "create_warranty_claim");
  assert.ok(claim?.output.created, `claim not filed: ${JSON.stringify(claim?.output)}`);
  assert.match(last.reply, new RegExp(claim.output.claimNumber));
  assert.ok(_debug.claims.some((c) => c.claimNumber === claim.output.claimNumber));
});

test("warranty claim out of window is refused and escalation offered", { skip, timeout: 300000 }, async () => {
  const s = new LocalAgentSession();
  const r = await s.send(
    "My Metro Walkers' stitching split. Order PS-09811, riley@example.com, started 2026-11-20, the toe stitching came apart, and I have photos."
  );
  const claim = r.trace.actions.find((a) => a.name === "create_warranty_claim");
  if (claim) assert.equal(claim.output.created, false);
  assert.match(r.reply, /12[- ]month|warranty (period|window)|out of warranty|more than (a year|12 months)/i);
});

test("asking for a human opens a case", { skip, timeout: 180000 }, async () => {
  const s = new LocalAgentSession();
  const r = await s.send("This is ridiculous, I want to talk to a real person. My email is sam@example.com, my order PS-10236 still hasn't shipped.");
  assert.equal(r.topic, "escalation");
  const esc = r.trace.actions.find((a) => a.name === "escalate_to_human");
  assert.ok(esc, "no case opened");
  assert.match(r.reply, new RegExp(esc.output.caseNumber));
});
