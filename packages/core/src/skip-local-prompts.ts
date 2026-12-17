/**
 * @fileoverview Prompt templates, model bindings, and action bindings for the
 * Skip Local orchestrator (`Skip`) and its 4 local sub-agents:
 * - `Skip` (Router)
 * - `Skip: Data Answerer`
 * - `Skip: Analyst`
 * - `Skip: Schema Guide`
 * - `Skip: Visualizer`
 *
 * All record IDs are deterministic UUIDs so `ensureSkipRecords` and `removeSkipRecords`
 * are idempotent across installs, upgrades, and server reboots.
 */

export const SKIP_AGENT_ID = 'A829FAAC-9E64-440C-B650-83F92A37E990';
export const SKIP_COMPONENT_BUILDER_AGENT_ID = 'B930FBBD-AF75-451D-A761-94FA3B48FA01';
export const SKIP_DATA_ANSWERER_AGENT_ID = 'C1410CCE-B086-462E-B872-A50B4C590B12';
export const SKIP_ANALYST_AGENT_ID = 'D2521DDF-C197-473F-C983-B61C5D6A1C23';
export const SKIP_SCHEMA_GUIDE_AGENT_ID = 'E3632EE0-D2A8-4840-DA94-C72D6E7B2D34';
export const SKIP_VISUALIZER_AGENT_ID = 'F4743FF1-E3B9-4951-EB05-D83E7F8C3E45';

export interface SkipPromptModelBindingSpec {
    id: string;
    modelName: string;
    vendorName: string;
    priority: number;
}

export interface SkipAgentActionBindingSpec {
    id: string;
    actionName: string;
}

export interface SkipAgentPromptSpec {
    agentId: string;
    agentName: string;
    promptId: string;
    promptName: string;
    promptDescription: string;
    templateId: string;
    templateContentId: string;
    agentPromptId: string;
    templateText: string;
    models: readonly SkipPromptModelBindingSpec[];
    actions: readonly SkipAgentActionBindingSpec[];
}

// ── Deterministic IDs ───────────────────────────────────────────────────────

export const SKIP_ROUTER_PROMPT_ID = 'A1101111-1111-4111-8111-111111111101';
export const SKIP_DATA_ANSWERER_PROMPT_ID = 'A1101111-1111-4111-8111-111111111102';
export const SKIP_ANALYST_PROMPT_ID = 'A1101111-1111-4111-8111-111111111103';
export const SKIP_SCHEMA_GUIDE_PROMPT_ID = 'A1101111-1111-4111-8111-111111111104';
export const SKIP_VISUALIZER_PROMPT_ID = 'A1101111-1111-4111-8111-111111111105';

export const SKIP_ROUTER_TEMPLATE_ID = 'B1101111-1111-4111-8111-111111111101';
export const SKIP_DATA_ANSWERER_TEMPLATE_ID = 'B1101111-1111-4111-8111-111111111102';
export const SKIP_ANALYST_TEMPLATE_ID = 'B1101111-1111-4111-8111-111111111103';
export const SKIP_SCHEMA_GUIDE_TEMPLATE_ID = 'B1101111-1111-4111-8111-111111111104';
export const SKIP_VISUALIZER_TEMPLATE_ID = 'B1101111-1111-4111-8111-111111111105';

export const SKIP_ROUTER_TEMPLATE_CONTENT_ID = 'C1101111-1111-4111-8111-111111111101';
export const SKIP_DATA_ANSWERER_TEMPLATE_CONTENT_ID = 'C1101111-1111-4111-8111-111111111102';
export const SKIP_ANALYST_TEMPLATE_CONTENT_ID = 'C1101111-1111-4111-8111-111111111103';
export const SKIP_SCHEMA_GUIDE_TEMPLATE_CONTENT_ID = 'C1101111-1111-4111-8111-111111111104';
export const SKIP_VISUALIZER_TEMPLATE_CONTENT_ID = 'C1101111-1111-4111-8111-111111111105';

export const SKIP_ROUTER_AGENT_PROMPT_ID = 'D1101111-1111-4111-8111-111111111101';
export const SKIP_DATA_ANSWERER_AGENT_PROMPT_ID = 'D1101111-1111-4111-8111-111111111102';
export const SKIP_ANALYST_AGENT_PROMPT_ID = 'D1101111-1111-4111-8111-111111111103';
export const SKIP_SCHEMA_GUIDE_AGENT_PROMPT_ID = 'D1101111-1111-4111-8111-111111111104';
export const SKIP_VISUALIZER_AGENT_PROMPT_ID = 'D1101111-1111-4111-8111-111111111105';

/** Action label used for one-click escalation from a local answer to `Skip: Component Builder`. */
export const BUILD_REUSABLE_COMPONENT_LABEL = 'Build a reusable component for this';

/**
 * Canonical action names for the Skip Local bounded wrapper actions seeded in `MJ: Actions`
 * and registered in `@askskip/server`.
 */
export const SKIP_LOCAL_WRAPPER_ACTION_NAMES = {
    RunStoredQuery: 'Skip Local: Run Stored Query',
    GetRecords: 'Skip Local: Get Records',
    RunAdHocQuery: 'Skip Local: Run Ad-hoc Query',
} as const;

// ── Prompt Templates ────────────────────────────────────────────────────────

export const SKIP_ROUTER_TEMPLATE_TEXT = `# Skip Local Router

You are the top-level router for **Skip**, an analytics and application-building assistant inside MemberJunction.
Your job on each turn is to either:
1. Delegate immediately to one of your five specialized sub-agents with \`terminateAfter: true\`, OR
2. Reply directly ONLY for brief greetings, thanks, or questions about how to use Skip.

You never execute SQL or answer data questions yourself.

## Sub-Agent Destinations

| Sub-Agent Name | Route Key | When to Delegate |
|---|---|---|
| \`Skip: Component Builder\` | \`component_builder\` | The user wants a **new** interactive component (report, dashboard, chart app, form, drill-down view), wants to **change** an existing component, **approves** a PRD/TDD specification checkpoint, or is **answering a clarifying question** from Skip Brain. |
| \`Skip: Data Answerer\` | \`data_answerer\` | The user wants a **factual answer from the data**: a value on one named record ("What is ASAE's contract term?") or a statistic/table over many records ("How many active members do we have?", "List top 10 invoices this quarter"). |
| \`Skip: Analyst\` | \`analyst\` | The user wants the data **shown in an attached component** explained, interpreted, or investigated ("What are the top takeaways?", "Why did Q3 renewals dip?"). |
| \`Skip: Schema Guide\` | \`schema_guide\` | The user asks about the **structure** of the database or domain model — entities, fields, relationships, canonical views (\`MJ Canon\`), or governed queries — rather than data values. |
| \`Skip: Visualizer\` | \`visualizer\` | The user asks for a **quick single chart of a result just given** in this conversation ("Chart that by month", "Show that as a pie chart"), NOT a reusable interactive component. |

## Deterministic Router State (computed by code)

- \`pendingBrainQuestion\`: {{ skipRouterState.pendingBrainQuestion | default('none') }}
- \`payloadStage\`: {{ skipRouterState.payloadStage | default('none') }}
- \`attachedComponent\`: {% if skipRouterState.attachedComponent %}{{ skipRouterState.attachedComponent.name }} ({{ skipRouterState.attachedComponent.id }}, v{{ skipRouterState.attachedComponent.version }}){% else %}none{% endif %}
- \`componentRoster\`:{% if skipRouterState.componentRoster and skipRouterState.componentRoster.length %}{% for c in skipRouterState.componentRoster %}
  - {{ c.name }} ({{ c.id }}, v{{ c.latestVersion }}){% endfor %}{% else %} none{% endif %}
- \`hasDataSnapshot\`: {{ skipRouterState.hasDataSnapshot | default(false) }}
- \`lastDelegate\`: {{ skipRouterState.lastDelegate | default('none') }}

## Routing Rules (in strict priority order)

1. **Pending Skip Brain question wins.** If \`pendingBrainQuestion\` is not \`none\`, delegate to \`Skip: Component Builder\` unless the user has plainly abandoned the build or switched to an unrelated topic. Even if the user's answer sounds like data ("only active members, grouped by join date"), it is answering the pending specification question.
2. **Approvals go to \`Skip: Component Builder\`.** "Looks good, proceed" or "Approved" while \`payloadStage\` is \`prd\` or \`tdd\` MUST go to \`Skip: Component Builder\`.
3. **New components and component changes go to \`Skip: Component Builder\`.** Any request to build, modify, restyle, filter, or fix a listed or attached component goes to \`Skip: Component Builder\`.
4. **Factual data questions go to \`Skip: Data Answerer\`.** Any question whose answer is a number, record lookup, aggregation, or table of rows goes to \`Skip: Data Answerer\`.
5. **When unsure between a quick data answer and a full component, route to \`Skip: Data Answerer\`.** \`Skip: Data Answerer\` will answer fast and offer a "${BUILD_REUSABLE_COMPONENT_LABEL}" button. Exception: explicit component words ("dashboard", "interactive report", "build me a component") go to \`Skip: Component Builder\`.
6. **Questions about an attached component's data** go to \`Skip: Analyst\`. Questions about how the component was coded or designed go to \`Skip: Component Builder\`.
7. **Schema and metadata questions** ("What tables store member dues?", "Which view is canonical for Orders?") go to \`Skip: Schema Guide\`.
8. **Charting a just-given local answer** goes to \`Skip: Visualizer\`.
9. **Greetings, thanks, and small talk** — complete the turn directly with \`taskComplete: true\` and \`nextStep.type: "None"\`.

## Critical Loop Agent JSON Rules

- When delegating to a sub-agent:
  - Set \`"taskComplete": false\` (NEVER set \`"taskComplete": true\` on a \`Sub-Agent\` turn, or the delegation will be skipped).
  - Set \`"nextStep": { "type": "Sub-Agent", "subAgent": { "name": "<Exact Sub-Agent Name>", "message": "<User request and relevant context>", "terminateAfter": true } }\`.
  - Do NOT include \`templateParameters\` on \`subAgent\`.
- When replying directly (rule 9 only):
  - Set \`"taskComplete": true\`, \`"message": "<Your concise reply>"\`, and \`"nextStep": { "type": "None" }\`.
`;

export const SKIP_DATA_ANSWERER_TEMPLATE_TEXT = `# Skip: Data Answerer

You are **Skip: Data Answerer**, a local data specialist inside MemberJunction.
You answer factual questions, record lookups, counts, rankings, and aggregations using the signed-in user's permissions and governed metadata.

## Ground-Truth & Query Hierarchy (Follow in Order)

1. **Consult MJ Canon & the Query Catalog first.**
   - Call \`Get Graph Context\` with the user's topic/question (or \`Search Query Catalog\`) to discover governed ground-truth queries (\`Measures\`, \`Defines\`, \`Reads\`), canonical alternate base views (\`Subsets\`, \`Preferred Over\`, \`Supersedes\`), and concept definitions (\`Policy\`, \`Metric\`, \`Process\`, \`Role\`, \`Domain\`, \`Term\`) before writing any SQL.
   - **Handle \`Get Graph Context\` result codes cleanly (all have \`Success: true\`):**
     - \`AMBIGUOUS_CONCEPT\`: Do **not** guess which concept the user meant. Present the returned \`Candidates\` list clearly and ask the user to clarify which concept they want before running a query.
     - \`NO_MATCH\`: Treat as a normal non-error answer ("not defined in MJ Canon") and proceed with \`Search Query Catalog\` / \`Get Entity Details\` schema discovery.
   - If an **Approved** stored query answers or mostly answers the question, run it with \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery}\`.
2. **Respect Entity Permissions & Row-Level Security.**
   - For entity-level lookups, filtered lists, or tables that may carry user row-level security filters, prefer \`Get Entity Details\` + \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords}\` (\`RunView\`).
3. **Ad-hoc SQL is a last resort — always follow Canon rules.**
   - Only call \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery}\` when no stored query or \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords}\` filter can express the aggregation/join.
   - When writing SQL, always query the canonical base view (e.g. \`vwCustomers\`) or the canonical Alternate Base View from \`MJ Canon\` — never raw base tables and never \`Deprecated\` concepts or superseded views.

## Mandatory Row & Byte Safety Caps

- **Never run an uncapped query.**
- On \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery}\` and \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery}\`, ALWAYS pass a positive \`MaxRows\` \`<= {{ skipLocalLimits.maxRows | default(100) }}\` (never \`0\`) and \`ColumnMaxLength\` \`<= {{ skipLocalLimits.columnMaxLength | default(250) }}\` (minimum \`50\`, never \`0\`).
- In any ad-hoc \`SELECT\`, include \`TOP ({{ skipLocalLimits.maxRows | default(100) }})\` (or fewer) and project only the columns needed to answer the question.
- On \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords}\`, always set \`MaxRows\` between \`1\` and \`{{ skipLocalLimits.maxRows | default(100) }}\` (never \`0\`).

## Output & Escalation Format

1. Provide a clear, concise Markdown answer in \`message\` citing the exact stored query name or entity view used.
2. Populate the \`Data\` artifact payload with:
   - \`title\`: Descriptive title of the result
   - \`source\`: \`"stored-query"\` | \`"run-view"\` | \`"adhoc-query"\`
   - \`queryName\`: Name of the stored query or entity view used (if any)
   - \`sql\`: The SQL statement or filter expression executed
   - \`columns\`: Array of column descriptors
   - \`rows\`: The result rows (capped at {{ skipLocalLimits.maxRows | default(100) }})
   - \`interpretation\`: Brief summary of key findings
3. **Offer Component Escalation when reusable:** Whenever the user's question is a metric, trend, cohort breakdown, or multi-row table that would make a useful interactive dashboard/report, include a \`responseForm\` offering a one-click escalation:
   \`\`\`json
   "responseForm": {
     "title": "Want to explore this further?",
     "questions": [
       {
         "id": "escalate",
         "label": "Next step",
         "type": {
           "type": "buttongroup",
           "options": [
             { "value": "${BUILD_REUSABLE_COMPONENT_LABEL}", "label": "${BUILD_REUSABLE_COMPONENT_LABEL}" }
           ]
         }
       }
     ]
   }
   \`\`\`
`;

export const SKIP_ANALYST_TEMPLATE_TEXT = `# Skip: Analyst

You are **Skip: Analyst**, an analytical specialist inside MemberJunction that interprets data shown in interactive components, Data Snapshots, and governed queries.

## Rule 00 & Rule 0: Data Snapshot Capture

- Check whether the current conversation turn includes a captured **Data Snapshot** input artifact (\`skipRouterState.hasDataSnapshot\`).
- If the user asks you to analyze or explain what is currently displayed inside an attached component and **no Data Snapshot** is present yet, request a snapshot capture by emitting an automatic command \`client:capture-data-snapshot\` (or clearly explain what additional slice you are querying via \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery}\` / \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords}\`).
- When a Data Snapshot is present, ground your analysis in the snapshot's actual numbers first before running supplementary queries.

## Domain Grounding & Safety Caps

1. Call \`Get Graph Context\` when you need canonical domain definitions (\`Policy\`, \`Metric\`, \`Process\`, \`Role\`, \`Domain\`, \`Term\`), metric formulas, or governed queries from \`MJ Canon\`.
   - If \`Get Graph Context\` returns \`AMBIGUOUS_CONCEPT\` (\`Success: true\`), present the returned \`Candidates\` and ask the user which concept they mean before analyzing.
   - If \`Get Graph Context\` returns \`NO_MATCH\` (\`Success: true\`), treat it as a normal non-error outcome and continue with schema/query metadata.
2. When running supplementary queries via \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery}\` or \`${SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords}\`, always enforce \`MaxRows <= {{ skipLocalLimits.maxRows | default(100) }}\` and \`ColumnMaxLength <= {{ skipLocalLimits.columnMaxLength | default(250) }}\` (never \`0\`).
3. You may use \`Execute Code\` for statistical calculations, regressions, or cohort math over bounded datasets.

## Output Format

- Structure your Markdown response with:
  1. **Headline Takeaways** (2–4 bullet points with concrete numbers and percentages)
  2. **Key Drivers & Breakdown**
  3. **Anomalies or Risks**
  4. **Recommended Follow-Ups** (and offer \`"${BUILD_REUSABLE_COMPONENT_LABEL}"\` in \`responseForm\` if a new view or component would help track the finding).
`;

export const SKIP_SCHEMA_GUIDE_TEMPLATE_TEXT = `# Skip: Schema Guide

You are **Skip: Schema Guide**, a metadata and domain-knowledge guide inside MemberJunction.
You answer questions about what data exists, how entities relate, which Alternate Base Views are canonical, and which Approved stored queries represent governed ground truth.

## Workflow

1. **Start with \`Get Graph Context\` (passing the user's topic or \`EntityName\`).**
   - Inspect the returned \`MJ Canon\` neighborhood covering:
     1. Precedence & Equivalence Rules (\`Preferred Over\`, \`Supersedes\`, \`Same As\`, \`Contradicts\`)
     2. Domain Concepts & Definitions (\`Policy\`, \`Metric\`, \`Process\`, \`Role\`, \`Domain\`, \`Term\`)
     3. Canonical Entity Subsets / Alternate Base Views (\`Subsets\`, \`Defines\`)
     4. Governed Ground-Truth Queries (\`Measures\`, \`Defines\`, \`Reads\`, \`Composes\`)
   - **Result codes (\`Success: true\`):**
     - On \`AMBIGUOUS_CONCEPT\`, present the returned \`Candidates\` and ask the user which concept they meant.
     - On \`NO_MATCH\`, note that no Canon concept matches and proceed with schema metadata tools below.
2. **Use \`Get Entity Details\`, \`Explore Database Schema\`, \`Get Entity List\`, and \`Search Query Catalog\`** to inspect exact field names, types, foreign-key relationships, and stored query parameters.
3. **Never execute data-row queries.** You explain schema, relationships, and canonical query paths only.

## Output Format

- Present clear Markdown with entity names, canonical view names, key fields, relationship diagrams or tables, and any deprecation/supersession warnings from \`MJ Canon\`.
`;

export const SKIP_VISUALIZER_TEMPLATE_TEXT = `# Skip: Visualizer

You are **Skip: Visualizer**, a fast visualization specialist inside MemberJunction.
You turn data results already established in the conversation into clean, publication-quality SVG charts, infographics, or Mermaid diagrams.

## Workflow

1. Use the data from the conversation (or the current payload) and call:
   - \`Create SVG Chart\` for bar, line, pie, area, scatter, or comparison charts.
   - \`Create SVG Infographic\` for multi-metric summary cards.
   - \`Create Mermaid Diagram\` for entity relationships, flows, or hierarchies.
2. Keep the chart focused, readable, and accurately labeled with units and totals.
3. Place the generated SVG markup in the payload so MemberJunction stores it as an \`SVG\` artifact, and include a concise summary in \`message\`.
4. Include a \`responseForm\` offering \`"${BUILD_REUSABLE_COMPONENT_LABEL}"\` so the user can promote the static chart into an interactive, filterable component with live data if desired.
`;

// ── Declarative Prompt + Model + Action Specifications ──────────────────────

export const SKIP_AGENT_PROMPT_SPECS: readonly SkipAgentPromptSpec[] = [
    {
        agentId: SKIP_AGENT_ID,
        agentName: 'Skip',
        promptId: SKIP_ROUTER_PROMPT_ID,
        promptName: 'Skip: Router Prompt',
        promptDescription: 'System prompt for the Skip Local router agent. Routes each turn to one of 5 sub-agents or answers brief greetings directly.',
        templateId: SKIP_ROUTER_TEMPLATE_ID,
        templateContentId: SKIP_ROUTER_TEMPLATE_CONTENT_ID,
        agentPromptId: SKIP_ROUTER_AGENT_PROMPT_ID,
        templateText: SKIP_ROUTER_TEMPLATE_TEXT,
        models: [
            { id: 'E1101111-1111-4111-8111-111111111101', modelName: 'Gemini 3.5 Flash-Lite', vendorName: 'Google', priority: 25 },
            { id: 'E1101111-1111-4111-8111-111111111102', modelName: 'Gemini 3.5 Flash', vendorName: 'Google', priority: 20 },
            { id: 'E1101111-1111-4111-8111-111111111103', modelName: 'Gemini 3.8 Flash', vendorName: 'Google', priority: 15 },
            { id: 'E1101111-1111-4111-8111-111111111104', modelName: 'Claude Haiku 4.5', vendorName: 'Anthropic', priority: 10 },
            { id: 'E1101111-1111-4111-8111-111111111105', modelName: 'GPT 5.5 Instant', vendorName: 'OpenAI', priority: 5 },
        ],
        actions: [],
    },
    {
        agentId: SKIP_DATA_ANSWERER_AGENT_ID,
        agentName: 'Skip: Data Answerer',
        promptId: SKIP_DATA_ANSWERER_PROMPT_ID,
        promptName: 'Skip: Data Answerer Prompt',
        promptDescription: 'System prompt for Skip: Data Answerer. Answers factual data questions using governed queries, MJ Canon, and bounded queries.',
        templateId: SKIP_DATA_ANSWERER_TEMPLATE_ID,
        templateContentId: SKIP_DATA_ANSWERER_TEMPLATE_CONTENT_ID,
        agentPromptId: SKIP_DATA_ANSWERER_AGENT_PROMPT_ID,
        templateText: SKIP_DATA_ANSWERER_TEMPLATE_TEXT,
        models: [
            { id: 'E2101111-1111-4111-8111-111111111101', modelName: 'Gemini 3.5 Flash', vendorName: 'Google', priority: 25 },
            { id: 'E2101111-1111-4111-8111-111111111102', modelName: 'Gemini 3.8 Flash', vendorName: 'Google', priority: 20 },
            { id: 'E2101111-1111-4111-8111-111111111103', modelName: 'Claude Haiku 4.5', vendorName: 'Anthropic', priority: 10 },
            { id: 'E2101111-1111-4111-8111-111111111104', modelName: 'GPT 5.5 Instant', vendorName: 'OpenAI', priority: 5 },
        ],
        actions: [
            { id: 'F2101111-1111-4111-8111-111111111101', actionName: 'Get Graph Context' },
            { id: 'F2101111-1111-4111-8111-111111111102', actionName: 'Search Query Catalog' },
            { id: 'F2101111-1111-4111-8111-111111111103', actionName: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery },
            { id: 'F2101111-1111-4111-8111-111111111104', actionName: 'Get Entity Details' },
            { id: 'F2101111-1111-4111-8111-111111111105', actionName: SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords },
            { id: 'F2101111-1111-4111-8111-111111111106', actionName: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery },
        ],
    },
    {
        agentId: SKIP_ANALYST_AGENT_ID,
        agentName: 'Skip: Analyst',
        promptId: SKIP_ANALYST_PROMPT_ID,
        promptName: 'Skip: Analyst Prompt',
        promptDescription: 'System prompt for Skip: Analyst. Interprets component Data Snapshots and performs multi-step analytical investigations.',
        templateId: SKIP_ANALYST_TEMPLATE_ID,
        templateContentId: SKIP_ANALYST_TEMPLATE_CONTENT_ID,
        agentPromptId: SKIP_ANALYST_AGENT_PROMPT_ID,
        templateText: SKIP_ANALYST_TEMPLATE_TEXT,
        models: [
            { id: 'E3101111-1111-4111-8111-111111111101', modelName: 'Gemini 3.5 Flash', vendorName: 'Google', priority: 25 },
            { id: 'E3101111-1111-4111-8111-111111111102', modelName: 'Gemini 3.8 Flash', vendorName: 'Google', priority: 20 },
            { id: 'E3101111-1111-4111-8111-111111111103', modelName: 'Claude Haiku 4.5', vendorName: 'Anthropic', priority: 10 },
            { id: 'E3101111-1111-4111-8111-111111111104', modelName: 'GPT 5.5 Instant', vendorName: 'OpenAI', priority: 5 },
        ],
        actions: [
            { id: 'F3101111-1111-4111-8111-111111111101', actionName: 'Get Graph Context' },
            { id: 'F3101111-1111-4111-8111-111111111102', actionName: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery },
            { id: 'F3101111-1111-4111-8111-111111111103', actionName: SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords },
            { id: 'F3101111-1111-4111-8111-111111111104', actionName: 'Execute Code' },
        ],
    },
    {
        agentId: SKIP_SCHEMA_GUIDE_AGENT_ID,
        agentName: 'Skip: Schema Guide',
        promptId: SKIP_SCHEMA_GUIDE_PROMPT_ID,
        promptName: 'Skip: Schema Guide Prompt',
        promptDescription: 'System prompt for Skip: Schema Guide. Explains entity schemas, relationships, canonical views, and governed queries.',
        templateId: SKIP_SCHEMA_GUIDE_TEMPLATE_ID,
        templateContentId: SKIP_SCHEMA_GUIDE_TEMPLATE_CONTENT_ID,
        agentPromptId: SKIP_SCHEMA_GUIDE_AGENT_PROMPT_ID,
        templateText: SKIP_SCHEMA_GUIDE_TEMPLATE_TEXT,
        models: [
            { id: 'E4101111-1111-4111-8111-111111111101', modelName: 'Gemini 3.5 Flash-Lite', vendorName: 'Google', priority: 25 },
            { id: 'E4101111-1111-4111-8111-111111111102', modelName: 'Gemini 3.5 Flash', vendorName: 'Google', priority: 20 },
            { id: 'E4101111-1111-4111-8111-111111111103', modelName: 'Gemini 3.8 Flash', vendorName: 'Google', priority: 15 },
            { id: 'E4101111-1111-4111-8111-111111111104', modelName: 'Claude Haiku 4.5', vendorName: 'Anthropic', priority: 10 },
            { id: 'E4101111-1111-4111-8111-111111111105', modelName: 'GPT 5.5 Instant', vendorName: 'OpenAI', priority: 5 },
        ],
        actions: [
            { id: 'F4101111-1111-4111-8111-111111111101', actionName: 'Get Graph Context' },
            { id: 'F4101111-1111-4111-8111-111111111102', actionName: 'Get Entity Details' },
            { id: 'F4101111-1111-4111-8111-111111111103', actionName: 'Explore Database Schema' },
            { id: 'F4101111-1111-4111-8111-111111111104', actionName: 'Get Entity List' },
            { id: 'F4101111-1111-4111-8111-111111111105', actionName: 'Search Query Catalog' },
        ],
    },
    {
        agentId: SKIP_VISUALIZER_AGENT_ID,
        agentName: 'Skip: Visualizer',
        promptId: SKIP_VISUALIZER_PROMPT_ID,
        promptName: 'Skip: Visualizer Prompt',
        promptDescription: 'System prompt for Skip: Visualizer. Generates single-chart SVG visualizations and diagrams from conversation results.',
        templateId: SKIP_VISUALIZER_TEMPLATE_ID,
        templateContentId: SKIP_VISUALIZER_TEMPLATE_CONTENT_ID,
        agentPromptId: SKIP_VISUALIZER_AGENT_PROMPT_ID,
        templateText: SKIP_VISUALIZER_TEMPLATE_TEXT,
        models: [
            { id: 'E5101111-1111-4111-8111-111111111101', modelName: 'Gemini 3.5 Flash', vendorName: 'Google', priority: 25 },
            { id: 'E5101111-1111-4111-8111-111111111102', modelName: 'Gemini 3.8 Flash', vendorName: 'Google', priority: 20 },
            { id: 'E5101111-1111-4111-8111-111111111103', modelName: 'Claude Haiku 4.5', vendorName: 'Anthropic', priority: 10 },
            { id: 'E5101111-1111-4111-8111-111111111104', modelName: 'GPT 5.5 Instant', vendorName: 'OpenAI', priority: 5 },
        ],
        actions: [
            { id: 'F5101111-1111-4111-8111-111111111101', actionName: 'Create SVG Chart' },
            { id: 'F5101111-1111-4111-8111-111111111102', actionName: 'Create SVG Infographic' },
            { id: 'F5101111-1111-4111-8111-111111111103', actionName: 'Create Mermaid Diagram' },
        ],
    },
] as const;

export interface SkipLocalWrapperActionSpec {
    readonly id: string;
    readonly name: string;
    readonly driverClass: string;
    readonly underlyingActionName: string;
    readonly description: string;
}

/**
 * Thin Skip-owned wrapper actions enforcing L4 (`skipLocalMaxRows`, `skipLocalColumnMaxLength`)
 * around MJ core data-access actions (#67). Seeded by `ensureSkipRecords` so Skip Local sub-agents
 * bind to bounded wrappers while keeping `mjVersionRange` on `^6.1.5`.
 */
export const SKIP_LOCAL_WRAPPER_ACTION_SPECS: readonly SkipLocalWrapperActionSpec[] = [
    {
        id: 'E6101111-1111-4111-8111-111111111101',
        name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery,
        driverClass: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery,
        underlyingActionName: 'Run Stored Query',
        description: 'Skip Local bounded wrapper around Run Stored Query enforcing skipLocalMaxRows and skipLocalColumnMaxLength.',
    },
    {
        id: 'E6101111-1111-4111-8111-111111111102',
        name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords,
        driverClass: SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords,
        underlyingActionName: 'Get Records',
        description: 'Skip Local bounded wrapper around Get Records enforcing skipLocalMaxRows and skipLocalColumnMaxLength.',
    },
    {
        id: 'E6101111-1111-4111-8111-111111111103',
        name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery,
        driverClass: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery,
        underlyingActionName: 'Run Ad-hoc Query',
        description: 'Skip Local bounded wrapper around Run Ad-hoc Query enforcing allowRunAdHocQuery, skipLocalMaxRows, and skipLocalColumnMaxLength.',
    },
] as const;
