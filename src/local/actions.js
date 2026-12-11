// Actions are the only things a topic can do. Each topic gets a subset of these,
// the way Agentforce attaches actions (prompt templates, flows, Apex) to a topic.
import path from "node:path";
import { loadLibrary } from "./retriever.js";
import { callClaude, textOf } from "./claude.js";
import { findOrder, addClaim, addCase } from "./store.js";

const library = loadLibrary([path.resolve(import.meta.dirname, "../../data/faq.md")]);

// ---- The RAG prompt template (Agentforce: a Flex prompt in Prompt Builder) ----
export const FAQ_PROMPT_TEMPLATE = `You are answering a customer question for Pacer Shoes using ONLY the knowledge excerpts below.

Rules:
- Answer from the excerpts. Do not use outside knowledge about shipping, returns or warranties.
- If the excerpts do not contain the answer, reply exactly: NOT_IN_KNOWLEDGE
- Be brief: 1-3 sentences, plain language, include the specific numbers (days, dollars, miles) the excerpts give.

<knowledge>
{{retrieved_knowledge}}
</knowledge>

Customer question: {{question}}`;

function render(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");
}

const MONTH_MS = 30.44 * 24 * 3600 * 1000;

export const ACTIONS = {
  answer_faq: {
    definition: {
      name: "answer_faq",
      description:
        "Answers a customer's policy or how-to question (shipping, returns, refunds, warranty terms, sizing, payments, rewards) grounded in the company knowledge library. Returns the grounded answer and its sources.",
      strict: true,
      input_schema: {
        type: "object",
        properties: { question: { type: "string", description: "The customer's question, rewritten to stand alone." } },
        required: ["question"],
        additionalProperties: false,
      },
    },
    async run({ question }) {
      const hits = library.search(question, 3);
      if (hits.length === 0) return { answer: "NOT_IN_KNOWLEDGE", sources: [] };
      const knowledge = hits.map((h, i) => `[${i + 1}] ${h.section} > ${h.title}\n${h.text}`).join("\n\n");
      const res = await callClaude({
        max_tokens: 2000,
        output_config: { effort: "low" },
        messages: [{ role: "user", content: render(FAQ_PROMPT_TEMPLATE, { retrieved_knowledge: knowledge, question }) }],
      });
      return {
        answer: res.stop_reason === "refusal" ? "NOT_IN_KNOWLEDGE" : textOf(res),
        sources: hits.map((h) => ({ title: h.title, section: h.section, score: h.score })),
      };
    },
  },

  lookup_order: {
    definition: {
      name: "lookup_order",
      description: "Looks up an order's status, items, carrier, tracking number and delivery dates. Needs the order number and the email on the order.",
      strict: true,
      input_schema: {
        type: "object",
        properties: {
          order_number: { type: "string", description: "Order number, e.g. PS-10234" },
          email: { type: "string", description: "Email address used on the order" },
        },
        required: ["order_number", "email"],
        additionalProperties: false,
      },
    },
    async run({ order_number, email }) {
      const o = findOrder(order_number, email);
      if (!o) return { found: false, message: `No order ${order_number} found.` };
      if (o === "email_mismatch") return { found: false, message: "That email does not match the order. Ask the customer to check both." };
      const { email: _hidden, ...safe } = o;
      return { found: true, order: safe };
    },
  },

  create_warranty_claim: {
    definition: {
      name: "create_warranty_claim",
      description:
        "Files a warranty claim for a manufacturing defect. Only call once every field has been given by the customer. Checks the 12-month warranty window against the delivery date.",
      strict: true,
      input_schema: {
        type: "object",
        properties: {
          order_number: { type: "string" },
          email: { type: "string" },
          product: { type: "string", description: "Product name from the order" },
          issue_start_date: { type: "string", description: "When the problem started, YYYY-MM-DD" },
          defect_description: { type: "string" },
          photos_provided: { type: "boolean", description: "True if the customer confirmed they have photos of the damage" },
        },
        required: ["order_number", "email", "product", "issue_start_date", "defect_description", "photos_provided"],
        additionalProperties: false,
      },
    },
    async run(input) {
      const o = findOrder(input.order_number, input.email);
      if (!o || o === "email_mismatch") return { created: false, reason: "Order not found for that order number and email." };
      const item = o.items.find((i) => i.product.toLowerCase().includes(input.product.toLowerCase().replace(/^pacer\s+/, "")));
      if (!item) return { created: false, reason: `${input.product} is not on order ${o.orderNumber}. Items: ${o.items.map((i) => i.product).join(", ")}` };
      if (!o.deliveredOn) return { created: false, reason: "Order has not been delivered yet, so a warranty claim cannot be filed." };
      const months = (Date.now() - new Date(o.deliveredOn).getTime()) / MONTH_MS;
      if (months > 12) return { created: false, reason: `Out of warranty: delivered ${o.deliveredOn}, more than 12 months ago.`, suggest: "Offer escalation to a human agent if the customer disagrees." };
      if (!input.photos_provided) return { created: false, reason: "Photos of the damage are required before a claim can be filed." };
      const claim = addClaim({ orderNumber: o.orderNumber, product: item.product, issueStartDate: input.issue_start_date, defect: input.defect_description });
      return { created: true, claimNumber: claim.claimNumber, next: "Reviewed within 3 business days; customer will get an email with a photo upload link." };
    },
  },

  escalate_to_human: {
    definition: {
      name: "escalate_to_human",
      description: "Opens a support case and hands the conversation to a human agent. Use when the customer asks for a person, is upset, or the request is outside what the actions can do.",
      strict: true,
      input_schema: {
        type: "object",
        properties: {
          summary: { type: "string", description: "One-paragraph summary of the issue for the human agent" },
          email: { type: "string", description: "Customer email if known, otherwise empty string" },
          priority: { type: "string", enum: ["Low", "Medium", "High"] },
        },
        required: ["summary", "email", "priority"],
        additionalProperties: false,
      },
    },
    async run(input) {
      const c = addCase(input);
      return { caseNumber: c.caseNumber, message: "A human agent will reply by email within 1 business day." };
    },
  },
};

export { library };
