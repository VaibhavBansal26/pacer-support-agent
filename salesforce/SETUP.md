# Running the agent on Salesforce Agentforce

The local engine in `src/local/` mirrors this setup one-to-one, so you can copy the
text straight across. Once the agent is active, set the `SF_*` values in `.env` and the
storefront talks to Agentforce through the Agent API instead.

| Local engine | Agentforce |
|---|---|
| `router.js` (picks a topic from scope text) | Atlas Reasoning Engine |
| `topics.js` → `scope` | Topic **Classification Description** + **Scope** |
| `topics.js` → `instructions` | Topic **Instructions** |
| `topics.js` → `actions` | Actions attached to the topic |
| `data/faq.md` + `retriever.js` (BM25) | **Agentforce Data Library** (File) — chunking, embedding, retrieval managed for you |
| `FAQ_PROMPT_TEMPLATE` in `actions.js` | **Flex prompt template** in Prompt Builder |
| `lookup_order`, `create_warranty_claim`, `escalate_to_human` | Flow or Apex actions on your Order / Case / custom Warranty Claim objects |

## 1. Org and licences
1. Sign up for an Agentforce developer org (includes Agentforce and Data Cloud).
2. Setup → **Agentforce Agents** (or Salesforce Go → Agentforce Default): confirm Agentforce is on.
3. Setup → **Data Cloud Setup Home**: finish the wizard. Allow 30–40 minutes.

## 2. Knowledge (Data Library)
1. Turn `data/faq.md` into a PDF (open it in any editor and print to PDF, or `pandoc data/faq.md -o faq.pdf`).
2. Setup → **Agentforce Data Library** → New → data type **File** → upload `faq.pdf`. Wait until indexing finishes.
3. Assign the Data Cloud permission set to the agent's **Einstein agent user**. Without it, retrieval returns nothing and the agent answers "I don't know" with no error.

## 3. RAG prompt template
Prompt Builder → New → **Flex** template, name `Answer FAQ From Knowledge`, one input `question` (Free Text).
Paste the text of `FAQ_PROMPT_TEMPLATE` from `src/local/actions.js`, then:
- replace `{{question}}` with the `question` input resource,
- replace `{{retrieved_knowledge}}` with the Data Library retriever resource (Resources → Retrievers → your library), with the `question` input as its query.

Use **Preview** with a few questions from the tests (`test/agent.e2e.test.js`) before activating.

## 4. Agent and topics
Agentforce Builder → New Agent → **Agentforce Service Agent**. Delete the default topics.
For each entry in `src/local/topics.js` except `off_topic` (Agentforce has its own), create a topic:

- **Name**: the `label`
- **Classification Description / Scope**: the `scope` text
- **Instructions**: one instruction per bullet of `instructions` (drop the shared preamble into the agent's role/company description)

Attach actions:
- **General FAQ**: the `Answer FAQ From Knowledge` prompt template.
- **Order Status**: a Flow `Get Order Status` (inputs order number + email, Get Records on Order, outputs status/carrier/tracking/dates), plus the prompt template.
- **Warranty Claims**: a Flow or Apex action `Create Warranty Claim` with the six inputs in `create_warranty_claim`, applying the same 12-month check; plus `Get Order Status` and the prompt template.
- **Escalation**: the standard **Escalate Conversation** / Create Case action.

Test in the Builder's conversation preview, check the routing trace, then **Activate**.

## 5. Agent API access
Follow <https://developer.salesforce.com/docs/ai/agentforce/guide/agent-api-get-started.html>:
1. Create an **External Client App** with OAuth on, scopes `api`, `refresh_token, offline_access`, `chatbot_api`, `sfap_api`.
2. Enable **Client Credentials Flow** and set a run-as user. Turn off "Require PKCE" and "Require secret for refresh token" if your org enables them.
3. Add the app to the agent's **Connections** tab.
4. Copy the consumer key and secret, your My Domain host and the agent ID (the `0Xx…` id in the Builder URL) into `.env`.

Then `npm start`: the chat header reads "Salesforce Agentforce".
