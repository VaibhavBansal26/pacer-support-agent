# Pacer Shoes: e-commerce support agent

A demo shoe store with a support chat that does three things: answers policy questions from a knowledge file (RAG), looks up orders, and files warranty claims by collecting the details over several messages. It is based on the article *Building an E-Commerce Support AI Agent with AgentForce APIs: RAG, Routing, and Zero Vector Store Management*.

There are two backends behind the same chat:

- **`agentforce`**: the storefront calls a Salesforce Agentforce Service Agent through the Agent API, as the article does. Setup steps are in [salesforce/SETUP.md](salesforce/SETUP.md).
- **`local`**: runs the same design on Claude, so it works without a Salesforce org:
  - A **router** (playing the part of the Atlas Reasoning Engine) reads only the topic scope descriptions and picks a topic.
  - Each **topic** brings its own instructions and its own actions into context, and nothing else.
  - **RAG** works with no vector store to manage. `data/faq.md` is split into chunks and ranked with BM25 when the server starts, then a grounded prompt template answers from the top excerpts.

If all the `SF_*` values are set the server uses `agentforce`; otherwise it uses `local`. Set `AGENT_MODE` to choose one yourself.

## Run it

```bash
npm install
cp .env.sample .env      # local mode needs only ANTHROPIC_API_KEY (or run `ant auth login`)
npm start                # http://localhost:3000
```

Click **Need help?** and try:
- "Do you ship to Canada?" → General FAQ, answered from the knowledge file
- "Where is order PS-10234?" then "alex@example.com" → Order Status
- "The sole is peeling off my Trail Climbers", then order PS-10235 / jordan@example.com → Warranty Claims
- "Write me a poem about cats" → Off Topic, declined

The **trace** toggle shows the topic picked for each message, the router's reason, and every action's input and output. It plays the role of the Agentforce Builder's tracing view. Agentforce mode doesn't return topic information, so it shows no trace.

Demo orders are in `data/orders.json`. PS-09811 was delivered more than 12 months ago, so it's useful for testing a warranty refusal.

## Layout

```
server.js                 Express: storefront, chat session API, picks the backend
src/agentforce.js         Agent API client (OAuth client credentials, sessions, messages)
src/local/router.js       topic router (structured output over the topic scopes)
src/local/topics.js       topics: scope, instructions, allowed actions
src/local/actions.js      answer_faq (RAG prompt template), lookup_order, create_warranty_claim, escalate_to_human
src/local/retriever.js    markdown chunker + BM25 index (the "Data Library")
src/local/agent.js        per-conversation session: route, then the topic's tool loop
src/local/store.js        orders, claims and cases (JSON files standing in for Salesforce records)
data/faq.md               knowledge base: edit it and restart to change answers
public/                   storefront and chat widget (vanilla JS)
test/                     retriever unit tests + live conversation tests
```

## Tests

```bash
npm test                 # 8 offline retriever tests + 7 live conversation tests (need ANTHROPIC_API_KEY)
SKIP_E2E=1 npm test      # offline only
```

The live tests cover: grounded FAQ answers, no made-up policy for unknown questions, off-topic refusal, asking for the email before an order lookup, a multi-turn warranty claim, an out-of-warranty refusal, and escalation to a person.

## Notes

- The local engine uses `claude-opus-5-5` (override with `CLAUDE_MODEL`) and turns on server-side refusal fallbacks (`fallbacks: "default"`). Routing and the RAG step run at low effort; topic conversations run at medium.
- A topic can only run the actions listed for it. The server enforces this even if the model asks for a different action.
- Sessions live in memory and expire after 30 minutes idle. Claims and cases are written to `data/claims.json` and `data/cases.json`.
