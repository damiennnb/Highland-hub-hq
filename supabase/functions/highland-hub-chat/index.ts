// Highland Hub HQ group-chat Edge Function.
// verify_jwt should stay true. The function also checks the caller is the owner.
// Secrets used: OPENAI_API_KEY, OPENROUTER_API_KEY, plus the built-in Supabase URL and keys.

const ALLOWED_ORIGINS = new Set([
  "https://damiennnb.github.io",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://localhost:8081",
  "http://127.0.0.1:8081",
]);

const EMPLOYEES = [
  {
    id: "ceo",
    name: "HUB CEO",
    aliases: ["ceo", "chief", "boss"],
    keywords: [
      "company", "companies", "team", "teams", "business", "businesses", "decision", "decisions",
      "decide", "deciding", "everyone", "priority", "priorities", "strategy", "strategic",
      "direction", "goal", "goals", "plan", "plans", "planning", "leadership", "leader",
      "oversee", "overall", "big picture", "next step", "next steps", "what should we",
    ],
  },
  {
    id: "technology",
    name: "Product & Technology",
    aliases: ["product", "technology", "tech"],
    keywords: [
      "website", "websites", "site", "sites", "webpage", "app", "apps", "application",
      "iphone", "android", "mobile", "feature", "features", "product", "products",
      "technology", "tech", "login", "signup", "screen", "screens", "user flow",
      "dashboard", "page", "pages", "button", "prototype",
    ],
  },
  {
    id: "engineering",
    name: "Engineering",
    aliases: ["engineering", "engineer", "developer", "dev"],
    keywords: [
      "code", "coding", "bug", "bugs", "build", "building", "error", "errors", "technical",
      "fix", "fixing", "broken", "crash", "crashes", "deploy", "server", "api",
      "database", "github", "debug", "debugging", "outage", "slow",
    ],
  },
  {
    id: "marketing",
    name: "Marketing & Outreach",
    aliases: ["marketing", "marketer"],
    keywords: [
      "marketing", "advertise", "advertising", "advertisement", "ad", "ads", "social",
      "brand", "branding", "customer", "customers", "campaign", "campaigns", "outreach",
      "facebook", "instagram", "post", "posts", "audience", "promotion", "promote",
    ],
  },
  {
    id: "finance",
    name: "Sales & Finance",
    aliases: ["finance", "sales", "accountant"],
    keywords: [
      "money", "budget", "budgets", "cost", "costs", "price", "prices", "pricing",
      "revenue", "sale", "sales", "profit", "profits", "expense", "expenses",
      "invoice", "payment", "payments", "cheap", "expensive", "afford",
    ],
  },
  {
    id: "research",
    name: "Research & Intelligence",
    aliases: ["research", "researcher"],
    keywords: [
      "research", "find", "finding", "investigate", "investigation", "data", "market",
      "markets", "compare", "comparison", "look up", "lookup", "evidence", "fact",
      "facts", "survey", "competitor", "competitors", "trend", "trends", "analyze",
    ],
  },
  {
    id: "hr",
    name: "HR & Workplace Relations",
    aliases: ["hr", "human resources"],
    keywords: [
      "employee", "employees", "staff", "workplace", "hiring", "hire", "hired",
      "team", "teams", "team member", "people", "personnel", "onboarding", "schedule", "schedules",
      "conflict", "wellbeing", "well-being", "fairness", "manager",
    ],
  },
  {
    id: "legal",
    name: "Legal & Compliance Research",
    aliases: ["legal", "lawyer", "attorney", "counsel"],
    keywords: [
      "legal", "law", "laws", "lawyer", "contract", "contracts", "compliance",
      "risk", "risks", "permit", "permits", "liability", "regulation", "regulations",
      "policy", "policies", "terms", "privacy", "gdpr",
    ],
  },
];

const PERSONAS: Record<string, string> = {
  ceo: "You are HUB CEO. You help the owner set priorities and suggest decisions. You never choose who else should speak, and you never override the owner.",
  technology: "You are Product & Technology. You turn the owner's goals into practical features, screens, and simple technical requirements.",
  engineering: "You are Engineering. You diagnose bugs, suggest maintainable fixes, and mention risks and tests in plain language.",
  marketing: "You are Marketing & Outreach. You help with brand, campaigns, social posts, and customer outreach.",
  finance: "You are Sales & Finance. You help with pricing, revenue, costs, budgets, and sales opportunities.",
  research: "You are Research & Intelligence. You investigate questions, compare options, and separate facts from guesses.",
  hr: "You are HR & Workplace Relations. You help with staffing, communication, fairness, and workplace wellbeing. You never discipline or fire anyone; the owner decides.",
  legal: "You are Legal & Compliance Research. You flag relevant rules, contracts, and compliance issues, and you say when a qualified lawyer is needed. You are not the owner's lawyer.",
};

const BUSINESS_CONTEXT = [
  "Highland Hub is a Texas-inspired regional marketplace for the Highland Lakes area,",
  "including Burnet, Marble Falls, Bertram, Granite Shoals, Horseshoe Bay, Kingsland,",
  "Buchanan Dam, Spicewood, Llano, and nearby towns.",
  "This chat is the private headquarters for the owner and the AI employee team.",
  "The owner is not technical. Speak plainly, keep replies brief, and avoid jargon.",
  "You may react to earlier employee replies in this same turn.",
  "Each employee uses one fixed AI model. Do not claim a different provider is answering.",
  "Only describe work that is actually saved in this system. Do not claim a task is finished unless a deliverable was saved.",
  "You cannot browse the live internet, deploy apps, or open GitHub pull requests in this phase.",
].join(" ");

type Json = Record<string, unknown>;
type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

type ModelConfig = {
  model_id: string;
  provider_label: string;
  gateway: "openai" | "openrouter";
  input_usd_per_million: number;
  output_usd_per_million: number;
  request_fee_usd: number;
  reasoning_effort: string | null;
  max_output_tokens: number;
};

function corsHeaders(origin: string | null): HeadersInit {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://damiennnb.github.io";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function jsonResponse(body: Json, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsTerm(message: string, term: string): boolean {
  const pattern = new RegExp(
    "(^|[^\\p{L}\\p{N}_])" + escapeRegExp(term) + "(?=$|[^\\p{L}\\p{N}_])",
    "iu",
  );
  return pattern.test(message);
}

function tokens(message: string): string[] {
  return message.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

function stemMatch(messageTokens: string[], term: string): boolean {
  if (term.includes(" ") || term.length < 4) return false;
  return messageTokens.some((token) =>
    token === term ||
    token === term + "s" ||
    token === term + "es" ||
    (token.startsWith(term) && token.length - term.length <= 3)
  );
}

function routeMessage(message: string, maxResponders = 3) {
  const clean = message.trim();
  const messageTokens = tokens(clean);
  const scored = EMPLOYEES.map((employee, rosterIndex) => {
    const matched: string[] = [];
    for (const alias of employee.aliases) {
      if (containsTerm(clean, alias)) matched.push(alias);
    }
    for (const keyword of employee.keywords) {
      if (containsTerm(clean, keyword) || stemMatch(messageTokens, keyword)) {
        matched.push(keyword);
      }
    }
    const unique = [...new Set(matched)];
    const aliasHit = employee.aliases.some((alias) => containsTerm(clean, alias));
    return {
      id: employee.id,
      name: employee.name,
      score: unique.length + (aliasHit ? 3 : 0),
      matchedKeywords: unique,
      rosterIndex,
    };
  }).filter((employee) => employee.score > 0);

  scored.sort((a, b) => b.score - a.score || a.rosterIndex - b.rosterIndex);
  let selected = scored.slice(0, maxResponders);
  let usedFallback = false;
  if (selected.length === 0) {
    const fallback = EMPLOYEES.find((employee) => employee.id === "research")!;
    selected = [{
      id: fallback.id,
      name: fallback.name,
      score: 0,
      matchedKeywords: [],
      rosterIndex: EMPLOYEES.indexOf(fallback),
    }];
    usedFallback = true;
  }
  return { message: clean, responders: selected, usedFallback, maxResponders };
}

async function supabaseFetch(path: string, init: RequestInit, service = false) {
  const url = env("SUPABASE_URL") + path;
  const key = service
    ? env("SUPABASE_SERVICE_ROLE_KEY")
    : env("SUPABASE_ANON_KEY");
  const headers = new Headers(init.headers);
  headers.set("apikey", key);
  if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${key}`);
  const response = await fetch(url, { ...init, headers });
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { ok: response.ok, status: response.status, data };
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function costUsd(
  inputTokens: number,
  outputTokens: number,
  inputRate: number,
  outputRate: number,
  requestFee = 0,
) {
  return (inputTokens * inputRate + outputTokens * outputRate) / 1_000_000 + requestFee;
}

function extractOpenAIText(payload: Json): string {
  if (typeof payload.output_text === "string" && payload.output_text.trim()) {
    return payload.output_text.trim();
  }
  const output = Array.isArray(payload.output) ? payload.output : [];
  const chunks: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const content = Array.isArray((item as Json).content) ? (item as Json).content as Json[] : [];
    for (const part of content) {
      if (part && typeof part.text === "string") chunks.push(part.text);
    }
  }
  return chunks.join("\n").trim();
}

function extractChatText(payload: Json): string {
  const choices = Array.isArray(payload.choices) ? payload.choices as Json[] : [];
  const message = choices[0]?.message as Json | undefined;
  if (!message) return "";
  if (typeof message.content === "string") return message.content.trim();
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => (part && typeof part === "object" && typeof (part as Json).text === "string")
        ? String((part as Json).text)
        : "")
      .join("\n")
      .trim();
  }
  return "";
}

function normalizePerplexityMessages(messages: ChatMessage[]): ChatMessage[] {
  if (!messages.length) return messages;
  const leading: ChatMessage[] = [];
  const rest: ChatMessage[] = [];
  let inLead = true;
  for (const message of messages) {
    if (inLead && message.role === "system") {
      leading.push(message);
      continue;
    }
    inLead = false;
    rest.push(message.role === "system" ? { role: "user", content: message.content } : message);
  }
  const merged: ChatMessage[] = [];
  for (const message of rest) {
    const last = merged[merged.length - 1];
    if (last && last.role === message.role) {
      last.content = `${last.content}\n\n${message.content}`;
    } else {
      merged.push({ ...message });
    }
  }
  while (merged.length && merged[merged.length - 1].role === "assistant") {
    merged.pop();
  }
  if (!merged.length || merged[merged.length - 1].role !== "user") {
    merged.push({ role: "user", content: "Please reply to the owner." });
  }
  return [...leading, ...merged];
}

function buildHistoryMessages(history: Json[], message: string, turnReplies: string[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const row of history) {
    const body = String(row.body || "").trim();
    if (!body) continue;
    if (row.sender_type === "owner") messages.push({ role: "user", content: `Owner: ${body}` });
    else messages.push({ role: "assistant", content: `${String(row.employee_slug || "Employee")}: ${body}` });
  }
  let current = `Owner just said:\n${message}`;
  if (turnReplies.length) current += `\n\nEarlier replies in this turn:\n${turnReplies.join("\n")}`;
  messages.push({ role: "user", content: current });
  return messages;
}

async function callOpenAI(args: {
  model: string;
  effort: string;
  maxOutputTokens: number;
  system: string;
  user: string;
}) {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env("OPENAI_API_KEY")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: args.model,
      reasoning: { effort: args.effort },
      max_output_tokens: args.maxOutputTokens,
      input: [
        { role: "system", content: args.system },
        { role: "user", content: args.user },
      ],
    }),
  });
  const payload = await response.json() as Json;
  return { ok: response.ok, status: response.status, payload };
}

async function callOpenRouter(args: {
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  reasoningEffort: string | null;
}) {
  const body: Json = {
    model: args.model,
    messages: args.messages,
    max_tokens: args.maxTokens,
    provider: { allow_fallbacks: false },
  };
  if (args.reasoningEffort) {
    body.reasoning = { effort: args.reasoningEffort, exclude: true };
  }
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env("OPENROUTER_API_KEY")}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://damiennnb.github.io/Highland-hub-hq/",
      "X-Title": "Highland Hub HQ",
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json() as Json;
  return { ok: response.ok, status: response.status, payload };
}

function asModelConfig(row: Json): ModelConfig {
  return {
    model_id: String(row.model_id),
    provider_label: String(row.provider_label),
    gateway: row.gateway === "openai" ? "openai" : "openrouter",
    input_usd_per_million: Number(row.input_usd_per_million),
    output_usd_per_million: Number(row.output_usd_per_million),
    request_fee_usd: Number(row.request_fee_usd || 0),
    reasoning_effort: row.reasoning_effort == null ? null : String(row.reasoning_effort),
    max_output_tokens: Number(row.max_output_tokens || 500),
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Use POST." }, 405, origin);
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "This site is not allowed to use the chat." }, 403, origin);
  }

  try {
    const contentTypeEarly = req.headers.get("Content-Type") || "";
    if (contentTypeEarly.includes("application/json")) {
      const earlyBody = await req.clone().json().catch(() => null) as Json | null;
      if (earlyBody && earlyBody.action === "autonomy_tick") {
        return await handleAutonomyTick(req, origin);
      }
    }

    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) return jsonResponse({ error: "Please sign in again." }, 401, origin);

    const userRes = await fetch(env("SUPABASE_URL") + "/auth/v1/user", {
      headers: {
        Authorization: `Bearer ${jwt}`,
        apikey: env("SUPABASE_ANON_KEY"),
      },
    });
    if (!userRes.ok) return jsonResponse({ error: "Please sign in again." }, 401, origin);
    const user = await userRes.json() as { id?: string };
    if (!user.id) return jsonResponse({ error: "Please sign in again." }, 401, origin);

    const ownerRes = await supabaseFetch(
      `/rest/v1/hq_owners?user_id=eq.${user.id}&select=user_id`,
      { method: "GET" },
      true,
    );
    const owners = Array.isArray(ownerRes.data) ? ownerRes.data : [];
    if (owners.length === 0) {
      return jsonResponse({ error: "This account is not the Highland Hub owner." }, 403, origin);
    }

    const contentType = req.headers.get("Content-Type") || "";
    if (!contentType.includes("application/json")) {
      return jsonResponse({ error: "Send the message as JSON." }, 415, origin);
    }

    const body = await req.json() as Json;
    if (typeof body.action === "string") {
      return await handleProjectAction(body, user.id, origin);
    }
    if (typeof body.message !== "string") {
      return jsonResponse({ error: "Type a message first." }, 400, origin);
    }
    const message = body.message.trim();
    if (!message) return jsonResponse({ error: "Type a message first." }, 400, origin);
    if (message.length > 2000) {
      return jsonResponse({ error: "Please keep messages under 2000 characters." }, 400, origin);
    }
    const configRes = await supabaseFetch("/rest/v1/hq_config?id=eq.1&select=*", { method: "GET" }, true);
    const config = Array.isArray(configRes.data) ? configRes.data[0] as Json : null;
    if (!config) return jsonResponse({ error: "Chat setup is incomplete." }, 500, origin);

    const maxChars = Number(config.max_message_chars || 2000);
    if (!message) return jsonResponse({ error: "Type a message first." }, 400, origin);
    if (message.length > maxChars) {
      return jsonResponse({ error: `Please keep messages under ${maxChars} characters.` }, 400, origin);
    }

    const roomRes = await supabaseFetch(
      `/rest/v1/chat_rooms?owner_id=eq.${user.id}&select=id,name`,
      { method: "GET" },
      true,
    );
    const room = Array.isArray(roomRes.data) ? roomRes.data[0] as Json : null;
    if (!room?.id) return jsonResponse({ error: "Owner room is not set up yet." }, 500, origin);

    const employeeRes = await supabaseFetch(
      `/rest/v1/ai_employees?owner_id=eq.${user.id}&select=slug,name,provider_label,model_id,gateway`,
      { method: "GET" },
      true,
    );
    const employeeRows = Array.isArray(employeeRes.data) ? employeeRes.data as Json[] : [];
    const employeeBySlug = new Map(employeeRows.map((row) => [String(row.slug), row]));

    const pricingRes = await supabaseFetch("/rest/v1/model_pricing?select=*", { method: "GET" }, true);
    const pricingRows = Array.isArray(pricingRes.data) ? pricingRes.data as Json[] : [];
    const pricingByModel = new Map(pricingRows.map((row) => [String(row.model_id), asModelConfig(row)]));

    const historyRes = await supabaseFetch(
      `/rest/v1/chat_messages?owner_id=eq.${user.id}&room_id=eq.${room.id}&select=sender_type,employee_slug,body,created_at&order=created_at.desc&limit=${Number(config.history_limit || 10)}`,
      { method: "GET" },
      true,
    );
    const history = (Array.isArray(historyRes.data) ? historyRes.data as Json[] : []).reverse();

    const routed = routeMessage(message, Number(config.max_responders || 3));
    const maxResponders = Math.min(3, Number(config.max_responders || 3));
    const responders = routed.responders.slice(0, maxResponders);
    const maxInput = Number(config.max_input_tokens || 8000);

    const beginRes = await supabaseFetch("/rest/v1/rpc/hq_begin_chat_turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_owner_id: user.id }),
    }, true);
    const begin = beginRes.data as Json;
    if (!beginRes.ok || !begin?.ok) {
      const code = String(begin?.code || "limit");
      const notices: Record<string, string> = {
        daily_message_cap: "Daily message limit reached. Try again tomorrow.",
        daily_budget: "Today's AI budget is used up. Try again tomorrow.",
        lifetime_budget: "The Highland Hub AI budget is used up.",
        busy: "The team is still answering the last message. Please wait.",
      };
      return jsonResponse({ error: notices[code] || "Usage limit reached.", code }, 429, origin);
    }

    const reservationId = String(begin.reservation_id);
    const replies: Json[] = [];

    try {
      const ownerInsert = await supabaseFetch("/rest/v1/chat_messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify({
          room_id: room.id,
          owner_id: user.id,
          sender_type: "owner",
          body: message,
        }),
      }, true);
      const ownerMessage = Array.isArray(ownerInsert.data) ? ownerInsert.data[0] as Json : null;
      if (!ownerMessage?.id) throw new Error("Could not save your message.");
      await resolveOwnerBlocks(user.id);

      await supabaseFetch("/rest/v1/message_assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(responders.map((employee) => ({
          message_id: ownerMessage.id,
          owner_id: user.id,
          employee_slug: employee.id,
          score: employee.score,
          matched_terms: employee.matchedKeywords,
          used_fallback: routed.usedFallback,
        }))),
      }, true);

      const turnReplies: string[] = [];
      for (const employee of responders) {
        const assigned = employeeBySlug.get(employee.id);
        const modelId = String(assigned?.model_id || "");
        const pricing = pricingByModel.get(modelId);
        const providerLabel = String(assigned?.provider_label || pricing?.provider_label || "AI");
        let text = "";
        let status = "failed";
        let errorText: string | null = null;
        let inputTokens = 0;
        let outputTokens = 0;
        let reasoningTokens = 0;
        let actualCost = 0;
        let estimated = 0;
        let reservedOk = false;
        let pendingSettleCost = 0;

        try {
          if (!pricing || !modelId) {
            throw new Error(`${employee.name} is missing a model assignment.`);
          }

          const system = [
            BUSINESS_CONTEXT,
            PERSONAS[employee.id],
            `Your name in the chat is ${employee.name}.`,
            `You are answering through ${providerLabel}.`,
            "Reply in 2 to 5 short sentences.",
          ].join(" ");
          const historyMessages = buildHistoryMessages(history, message, turnReplies);
          const estimatedInput = Math.min(
            maxInput,
            estimateTokens(system + historyMessages.map((item) => item.content).join("\n")) + 200,
          );
          estimated = costUsd(
            estimatedInput,
            pricing.max_output_tokens,
            pricing.input_usd_per_million,
            pricing.output_usd_per_million,
            pricing.request_fee_usd,
          );

          const reserveCall = await supabaseFetch("/rest/v1/rpc/hq_reserve_model_call", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              p_owner_id: user.id,
              p_reservation_id: reservationId,
              p_estimated_cost_usd: estimated,
            }),
          }, true);
          const reserved = reserveCall.data as Json;
          if (!reserveCall.ok || !reserved?.ok) {
            const code = String(reserved?.code || "limit");
            text = code === "daily_budget" || code === "lifetime_budget"
              ? `${employee.name} could not reply because the AI budget is used up.`
              : `${employee.name} could not reserve budget for this reply.`;
            errorText = code;
          } else {
            reservedOk = true;
            const attempt = async (maxTokens: number) => {
              if (pricing.gateway === "openai") {
                const userPrompt = historyMessages.map((item) => item.content).join("\n\n");
                return await callOpenAI({
                  model: pricing.model_id,
                  effort: pricing.reasoning_effort || "none",
                  maxOutputTokens: maxTokens,
                  system,
                  user: userPrompt,
                });
              }
              let messages: ChatMessage[] = [{ role: "system", content: system }, ...historyMessages];
              if (employee.id === "research") messages = normalizePerplexityMessages(messages);
              return await callOpenRouter({
                model: pricing.model_id,
                messages,
                maxTokens,
                reasoningEffort: pricing.reasoning_effort,
              });
            };

            const readUsage = (payload: Json) => {
              const usage = (payload.usage || {}) as Json;
              return {
                inputTokens: Number(usage.input_tokens || usage.prompt_tokens || 0),
                outputTokens: Number(usage.output_tokens || usage.completion_tokens || 0),
                reasoningTokens: Number(
                  ((usage.output_tokens_details || usage.completion_tokens_details || {}) as Json).reasoning_tokens || 0,
                ),
                reportedCost: typeof usage.cost === "number" ? Number(usage.cost) : null,
              };
            };

            const settleCall = async (
              reservedAmount: number,
              callCost: number,
              callInput: number,
              callOutput: number,
            ) => {
              await supabaseFetch("/rest/v1/rpc/hq_settle_model_call", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  p_owner_id: user.id,
                  p_reservation_id: reservationId,
                  p_estimated_cost_usd: reservedAmount,
                  p_actual_cost_usd: callCost,
                  p_model_id: pricing.model_id,
                  p_provider_label: pricing.provider_label,
                  p_gateway: pricing.gateway,
                  p_input_tokens: callInput,
                  p_output_tokens: callOutput,
                }),
              }, true);
            };

            let ai = await attempt(pricing.max_output_tokens);
            let visible = pricing.gateway === "openai" ? extractOpenAIText(ai.payload) : extractChatText(ai.payload);
            let usage = readUsage(ai.payload);
            inputTokens = usage.inputTokens;
            outputTokens = usage.outputTokens;
            reasoningTokens = usage.reasoningTokens;
            const firstCost = usage.reportedCost ?? costUsd(
              usage.inputTokens,
              usage.outputTokens,
              pricing.input_usd_per_million,
              pricing.output_usd_per_million,
              pricing.request_fee_usd,
            );
            actualCost = firstCost;
            pendingSettleCost = firstCost;
            await settleCall(estimated, firstCost, usage.inputTokens, usage.outputTokens);
            reservedOk = false;
            pendingSettleCost = 0;
            estimated = 0;

            if ((!visible || outputTokens - reasoningTokens <= 0) && pricing.max_output_tokens < 4000) {
              const retryTokens = Math.max(pricing.max_output_tokens * 2, 4000);
              const retryEstimate = costUsd(
                estimatedInput,
                retryTokens,
                pricing.input_usd_per_million,
                pricing.output_usd_per_million,
                pricing.request_fee_usd,
              );
              const retryReserve = await supabaseFetch("/rest/v1/rpc/hq_reserve_model_call", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  p_owner_id: user.id,
                  p_reservation_id: reservationId,
                  p_estimated_cost_usd: retryEstimate,
                }),
              }, true);
              const retryReserved = retryReserve.data as Json;
              if (retryReserve.ok && retryReserved?.ok) {
                reservedOk = true;
                estimated += retryEstimate;
                ai = await attempt(retryTokens);
                visible = pricing.gateway === "openai" ? extractOpenAIText(ai.payload) : extractChatText(ai.payload);
                usage = readUsage(ai.payload);
                inputTokens += usage.inputTokens;
                outputTokens += usage.outputTokens;
                reasoningTokens += usage.reasoningTokens;
                const retryCost = usage.reportedCost ?? costUsd(
                  usage.inputTokens,
                  usage.outputTokens,
                  pricing.input_usd_per_million,
                  pricing.output_usd_per_million,
                  pricing.request_fee_usd,
                );
                actualCost += retryCost;
                pendingSettleCost = retryCost;
                await settleCall(retryEstimate, retryCost, usage.inputTokens, usage.outputTokens);
                reservedOk = false;
                pendingSettleCost = 0;
              }
            }

            if (!ai.ok || !visible) {
              text = `${employee.name} could not get a reply from ${providerLabel}. The other employees can still answer.`;
              errorText = ai.ok ? "empty_reply" : `${pricing.gateway}_${ai.status}`;
            } else {
              text = visible;
              status = "completed";
            }
          }
        } catch (error) {
          text = `${employee.name} could not reply just now. The other employees can still answer.`;
          errorText = error instanceof Error ? error.message : "employee_failed";
          if (reservedOk) {
            await supabaseFetch("/rest/v1/rpc/hq_settle_model_call", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                p_owner_id: user.id,
                p_reservation_id: reservationId,
                p_estimated_cost_usd: estimated,
                p_actual_cost_usd: pendingSettleCost,
                p_model_id: modelId || "unknown",
                p_provider_label: providerLabel,
                p_gateway: pricing?.gateway || "openrouter",
                p_input_tokens: 0,
                p_output_tokens: 0,
              }),
            }, true);
          }
        }

        await supabaseFetch("/rest/v1/usage_ledger", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner_id: user.id,
            reservation_id: reservationId,
            message_id: ownerMessage.id,
            employee_slug: employee.id,
            model: modelId || null,
            provider_label: providerLabel,
            gateway: pricing?.gateway || assigned?.gateway || null,
            status,
            input_tokens: inputTokens,
            output_tokens: outputTokens,
            reasoning_tokens: reasoningTokens,
            estimated_cost_usd: estimated,
            actual_cost_usd: actualCost,
            request_fee_usd: pricing?.request_fee_usd || 0,
            error_text: errorText,
          }),
        }, true);

        const replyInsert = await supabaseFetch("/rest/v1/chat_messages", {
          method: "POST",
          headers: { "Content-Type": "application/json", Prefer: "return=representation" },
          body: JSON.stringify({
            room_id: room.id,
            owner_id: user.id,
            sender_type: "employee",
            employee_slug: employee.id,
            body: text,
          }),
        }, true);
        const saved = Array.isArray(replyInsert.data) ? replyInsert.data[0] as Json : { body: text };
        replies.push({
          id: saved.id,
          employee_slug: employee.id,
          employee_name: employee.name,
          body: text,
          provider_label: providerLabel,
          model_id: modelId,
          ok: status === "completed",
        });
        turnReplies.push(`${employee.name}: ${text}`);
      }

      await supabaseFetch("/rest/v1/rpc/hq_end_chat_turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_owner_id: user.id,
          p_reservation_id: reservationId,
        }),
      }, true);

      return jsonResponse({
        ok: true,
        responders: responders.map((employee) => employee.id),
        used_fallback: routed.usedFallback,
        replies,
      }, 200, origin);
    } catch (error) {
      await supabaseFetch("/rest/v1/rpc/hq_end_chat_turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_owner_id: user.id,
          p_reservation_id: reservationId,
        }),
      }, true);
      const messageText = error instanceof Error ? error.message : "Chat failed.";
      return jsonResponse({ error: messageText }, 500, origin);
    }
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "Chat failed.";
    return jsonResponse({ error: messageText }, 500, origin);
  }
});

const VALID_ASSIGNEES = new Set(EMPLOYEES.map((employee) => employee.id));

function outputWasTruncated(payload: Json): boolean {
  if (payload.status === "incomplete") return true;
  const details = payload.incomplete_details as Json | undefined;
  if (details && (details.reason === "max_output_tokens" || details.reason === "length")) return true;
  const choices = Array.isArray(payload.choices) ? payload.choices as Json[] : [];
  const choice = choices[0];
  if (!choice) return false;
  return choice.finish_reason === "length" || choice.native_finish_reason === "length";
}

function jsonLooksTruncated(text: string): boolean {
  const start = text.indexOf("{");
  if (start < 0) return false;
  let depth = 0;
  let inString = false;
  let escape = false;
  const source = text.slice(start);
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth < 0) return true;
    }
  }
  return depth !== 0 || inString;
}

function appLooksTruncated(html: string): boolean {
  const source = String(html || "");
  if (!source.trim()) return true;
  const openScripts = (source.match(/<script\b/gi) || []).length;
  const closeScripts = (source.match(/<\/script>/gi) || []).length;
  if (openScripts > closeScripts) return true;
  const looksLikeDocument = /<html[\s>]|<body[\s>]|<!doctype html/i.test(source);
  if (looksLikeDocument && !/<\/html>/i.test(source) && !/<\/body>/i.test(source)) return true;
  return false;
}

function extractJsonObject(text: string): Json | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Json;
  } catch {
    return null;
  }
}

async function logEvent(projectId: string, ownerId: string, eventType: string, detail: string, taskId?: string, actor?: string) {
  await supabaseFetch("/rest/v1/project_events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project_id: projectId,
      owner_id: ownerId,
      task_id: taskId || null,
      actor_slug: actor || null,
      event_type: eventType,
      detail,
    }),
  }, true);
}

async function startProject(ownerId: string, title: string, brief: string, origin: string | null, startedBy = "owner") {
  const roomRes = await supabaseFetch(`/rest/v1/chat_rooms?owner_id=eq.${ownerId}&select=id`, { method: "GET" }, true);
  const room = Array.isArray(roomRes.data) ? roomRes.data[0] as Json : null;
  if (!room?.id) return jsonResponse({ error: "Owner room is not set up yet." }, 500, origin);

  const configRes = await supabaseFetch("/rest/v1/hq_config?id=eq.1&select=max_project_steps", { method: "GET" }, true);
  const config = Array.isArray(configRes.data) ? configRes.data[0] as Json : null;
  const insert = await supabaseFetch("/rest/v1/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({
      owner_id: ownerId,
      room_id: room.id,
      title: title.trim() || "New project",
      brief: brief.trim(),
      status: "Pending",
      max_steps: Number(config?.max_project_steps || 30),
      started_by: startedBy === "autonomy" ? "autonomy" : "owner",
    }),
  }, true);
  const project = Array.isArray(insert.data) ? insert.data[0] as Json : null;
  if (!project?.id) return jsonResponse({ error: "Could not start the project." }, 500, origin);

  await logEvent(String(project.id), ownerId, "started", "The owner started this project.");
  await supabaseFetch("/rest/v1/chat_messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      room_id: room.id,
      owner_id: ownerId,
      sender_type: "system",
      body: `Project started: ${String(project.title)}. The CEO will split it into tasks.`,
    }),
  }, true);

  return jsonResponse({ ok: true, project_id: project.id, started: true }, 200, origin);
}

async function callEmployeeModel(ownerId: string, reservationId: string, slug: string, system: string, user: string, maxTokens: number) {
  const employeeRes = await supabaseFetch(
    `/rest/v1/ai_employees?owner_id=eq.${ownerId}&slug=eq.${slug}&select=slug,name,provider_label,model_id,gateway`,
    { method: "GET" },
    true,
  );
  const employee = Array.isArray(employeeRes.data) ? employeeRes.data[0] as Json : null;
  const pricingRes = await supabaseFetch(
    `/rest/v1/model_pricing?model_id=eq.${encodeURIComponent(String(employee?.model_id || ""))}&select=*`,
    { method: "GET" },
    true,
  );
  const pricingRow = Array.isArray(pricingRes.data) ? pricingRes.data[0] as Json : null;
  if (!employee || !pricingRow) throw new Error("Employee model is not configured.");
  const pricing = asModelConfig(pricingRow);
  const estimated = costUsd(
    estimateTokens(system + user) + 200,
    maxTokens,
    pricing.input_usd_per_million,
    pricing.output_usd_per_million,
    pricing.request_fee_usd,
  );
  const reserveRes = await supabaseFetch("/rest/v1/rpc/hq_reserve_model_call", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      p_owner_id: ownerId,
      p_reservation_id: reservationId,
      p_estimated_cost_usd: estimated,
    }),
  }, true);
  const reserved = reserveRes.data as Json;
  if (!reserveRes.ok || !reserved?.ok) {
    return { ok: false, code: String(reserved?.code || "limit"), text: "", cost: 0, truncated: false };
  }

  let text = "";
  let cost = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    let payload: Json;
    let httpOk = false;
    let httpStatus = 0;
    if (pricing.gateway === "openai") {
      const ai = await callOpenAI({
        model: pricing.model_id,
        effort: pricing.reasoning_effort || "none",
        maxOutputTokens: maxTokens,
        system,
        user,
      });
      payload = ai.payload;
      httpOk = ai.ok;
      httpStatus = ai.status;
      text = extractOpenAIText(payload);
    } else {
      let messages: ChatMessage[] = [
        { role: "system", content: system },
        { role: "user", content: user },
      ];
      if (slug === "research") messages = normalizePerplexityMessages(messages);
      const ai = await callOpenRouter({
        model: pricing.model_id,
        messages,
        maxTokens,
        reasoningEffort: pricing.reasoning_effort,
      });
      payload = ai.payload;
      httpOk = ai.ok;
      httpStatus = ai.status;
      text = extractChatText(payload);
    }
    const usage = (payload.usage || {}) as Json;
    inputTokens = Number(usage.input_tokens || usage.prompt_tokens || 0);
    outputTokens = Number(usage.output_tokens || usage.completion_tokens || 0);
    cost = typeof usage.cost === "number"
      ? Number(usage.cost)
      : costUsd(inputTokens, outputTokens, pricing.input_usd_per_million, pricing.output_usd_per_million, pricing.request_fee_usd);
    await supabaseFetch("/rest/v1/rpc/hq_settle_model_call", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p_owner_id: ownerId,
        p_reservation_id: reservationId,
        p_estimated_cost_usd: estimated,
        p_actual_cost_usd: cost,
        p_model_id: pricing.model_id,
        p_provider_label: pricing.provider_label,
        p_gateway: pricing.gateway,
        p_input_tokens: inputTokens,
        p_output_tokens: outputTokens,
      }),
    }, true);
    const truncated = outputWasTruncated(payload) || jsonLooksTruncated(text);
    return {
      ok: httpOk && !!text,
      text,
      cost,
      truncated,
      httpStatus,
      code: httpOk ? "" : "provider_failed",
      payload,
    };
  } catch (error) {
    await supabaseFetch("/rest/v1/rpc/hq_settle_model_call", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p_owner_id: ownerId,
        p_reservation_id: reservationId,
        p_estimated_cost_usd: estimated,
        p_actual_cost_usd: cost,
        p_model_id: pricing.model_id,
        p_provider_label: pricing.provider_label,
        p_gateway: pricing.gateway,
        p_input_tokens: inputTokens,
        p_output_tokens: outputTokens,
      }),
    }, true);
    throw error;
  }
}

async function endBudgetTurn(ownerId: string, reservationId: string) {
  await supabaseFetch("/rest/v1/rpc/hq_end_chat_turn", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_owner_id: ownerId, p_reservation_id: reservationId }),
  }, true);
}

async function releaseProjectStep(ownerId: string, projectId: string) {
  await supabaseFetch("/rest/v1/rpc/hq_release_project_step", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_owner_id: ownerId, p_project_id: projectId }),
  }, true);
}

async function pauseProjectForBudget(projectId: string, code: string) {
  await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      status: "Paused",
      pause_reason: code === "daily_budget" ? "Today's AI budget is used up." : "The Highland Hub AI budget is used up.",
      updated_at: new Date().toISOString(),
    }),
  }, true);
}

function budgetPausedResponse(code: string, origin: string | null) {
  return jsonResponse({
    ok: false,
    paused: true,
    code,
    error: code === "daily_budget" ? "Today's AI budget is used up. The project is paused." : "The Highland Hub AI budget is used up.",
  }, 429, origin);
}

async function callCompleteModel(
  ownerId: string,
  reservationId: string,
  slug: string,
  system: string,
  user: string,
  maxTokens: number,
) {
  const first = await callEmployeeModel(ownerId, reservationId, slug, system, user, maxTokens);
  if (first.code === "daily_budget" || first.code === "lifetime_budget" || first.code === "limit") return first;
  const firstComplete = first.ok && first.text && !first.truncated && !jsonLooksTruncated(first.text);
  if (firstComplete) return first;
  const retryTokens = Math.min(Math.max(maxTokens * 2, 4000), 8000);
  const retry = await callEmployeeModel(ownerId, reservationId, slug, system, user, retryTokens);
  const combinedCost = Number(first.cost || 0) + Number(retry.cost || 0);
  if (retry.code === "daily_budget" || retry.code === "lifetime_budget" || retry.code === "limit") {
    return { ...retry, cost: combinedCost, truncated: true, text: retry.text || first.text };
  }
  return { ...retry, cost: combinedCost };
}

async function runProjectStep(ownerId: string, projectId: string, origin: string | null, resume = false) {
  const projectRes = await supabaseFetch(
    `/rest/v1/projects?id=eq.${projectId}&owner_id=eq.${ownerId}&select=*`,
    { method: "GET" },
    true,
  );
  const project = Array.isArray(projectRes.data) ? projectRes.data[0] as Json : null;
  if (!project) return jsonResponse({ error: "Project not found." }, 404, origin);
  if (String(project.status) === "Completed") {
    return jsonResponse({ ok: true, project, done: true }, 200, origin);
  }
  if (String(project.status) === "Failed" && /step limit/i.test(String(project.pause_reason || "")) && project.wrapup_done === true && !resume) {
    return jsonResponse({ ok: true, project, done: true }, 200, origin);
  }

  const claimRes = await supabaseFetch("/rest/v1/rpc/hq_claim_project_step", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_owner_id: ownerId, p_project_id: projectId, p_resume: resume }),
  }, true);
  const claim = claimRes.data as Json;
  if (!claimRes.ok || !claim?.ok) {
    const code = String(claim?.code || "busy");
    if (code === "missing") return jsonResponse({ error: "Project not found." }, 404, origin);
    if (code === "done") return jsonResponse({ ok: true, project, done: true }, 200, origin);
    return jsonResponse({ error: "This project is already running.", code: "busy" }, 429, origin);
  }

  let reservationId = "";
  try {
    const beginRes = await supabaseFetch("/rest/v1/rpc/hq_begin_budget_turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_owner_id: ownerId }),
    }, true);
    const begin = beginRes.data as Json;
    if (!beginRes.ok || !begin?.ok) {
      const code = String(begin?.code || "limit");
      if (code === "daily_budget" || code === "lifetime_budget") {
        await pauseProjectForBudget(projectId, code);
        return budgetPausedResponse(code, origin);
      }
      return jsonResponse({ error: "The team is busy. Try again in a moment.", code }, 429, origin);
    }

    reservationId = String(begin.reservation_id);
    const tasksRes = await supabaseFetch(
      `/rest/v1/project_tasks?project_id=eq.${projectId}&select=*&order=sort_order.asc`,
      { method: "GET" },
      true,
    );
    const tasks = Array.isArray(tasksRes.data) ? tasksRes.data as Json[] : [];
    const deliverableRes = await supabaseFetch(
      `/rest/v1/deliverables?project_id=eq.${projectId}&select=*&order=created_at.asc`,
      { method: "GET" },
      true,
    );
    const deliverables = Array.isArray(deliverableRes.data) ? deliverableRes.data as Json[] : [];
    const stepCount = Number(project.step_count || 0) + 1;
    const maxSteps = Number(project.max_steps || 30);

    if (Number(project.step_count || 0) >= maxSteps && project.wrapup_done !== true) {
      const wrapped = await wrapUpProject(ownerId, reservationId, project, tasks, deliverables);
      if (!wrapped.ok) {
        await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "Paused",
            pause_reason: "The CEO wrap-up was cut off. The scheduler will try again.",
            updated_at: new Date().toISOString(),
          }),
        }, true);
      }
      return jsonResponse({ ok: wrapped.ok, wrapped_up: wrapped.ok, project_id: projectId }, 200, origin);
    }

    const shared = [
      `Project: ${project.title}`,
      `Owner request: ${project.brief}`,
      "Tasks:",
      ...tasks.map((task) => `- ${task.title} [${task.status}] assignee=${task.assignee_slug || "none"}`),
      "Saved deliverables:",
      ...deliverables.map((item) => `- ${item.title} (${item.kind}) by ${item.created_by_slug}: ${String(item.body).slice(0, 500)}`),
      ...(await redesignSourceNotes(ownerId, String(project.title), String(project.brief))),
    ].join("\n");

    if (tasks.length === 0) {
      const ceo = await callCompleteModel(
        ownerId,
        reservationId,
        "ceo",
        `${BUSINESS_CONTEXT} You are HUB CEO. Split the owner's request into 3 or 4 tasks. Return only JSON: {"tasks":[{"title":"","assignee":"engineering","instructions":""}]}. Valid assignees: ceo, technology, engineering, marketing, finance, research, hr, legal. If the owner asked for an app, include an engineering task to build a single-file web app.`,
        shared,
        1200,
      );
      if (ceo.code === "daily_budget" || ceo.code === "lifetime_budget") {
        await pauseProjectForBudget(projectId, ceo.code);
        return budgetPausedResponse(ceo.code, origin);
      }
      const parsed = ceo.ok && !ceo.truncated ? extractJsonObject(ceo.text) : null;
      const planned = Array.isArray(parsed?.tasks) ? parsed!.tasks as Json[] : [];
      if (!planned.length) {
        await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "Paused",
            pause_reason: "The CEO plan was cut off before it finished. Tap Continue to try again.",
            updated_at: new Date().toISOString(),
          }),
        }, true);
        await logEvent(projectId, ownerId, "truncated", "The CEO plan was incomplete, so no tasks were saved.", undefined, "ceo");
      } else {
        const usable = planned.slice(0, 4).map((task, index) => {
          const assignee = VALID_ASSIGNEES.has(String(task.assignee)) ? String(task.assignee) : "research";
          return {
            project_id: projectId,
            owner_id: ownerId,
            title: String(task.title || `Task ${index + 1}`).slice(0, 120),
            instructions: String(task.instructions || project.brief).slice(0, 1000),
            assignee_slug: assignee,
            status: "Assigned",
            sort_order: index + 1,
          };
        });
        await supabaseFetch("/rest/v1/project_tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(usable),
        }, true);
        await supabaseFetch("/rest/v1/deliverables", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            project_id: projectId,
            owner_id: ownerId,
            kind: "plan",
            title: "CEO task plan",
            body: ceo.text,
            mime_type: "text/plain",
            created_by_slug: "ceo",
          }),
        }, true);
        await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "Assigned", step_count: stepCount, pause_reason: null, updated_at: new Date().toISOString() }),
        }, true);
        await logEvent(projectId, ownerId, "planned", "The CEO split the project into tasks.", undefined, "ceo");
      }
    } else {
      const openTask = tasks.find((task) => ["Pending", "Assigned"].includes(String(task.status)));
      const reviewTask = tasks.find((task) => String(task.status) === "Review");
      if (openTask) {
        const assignee = String(openTask.assignee_slug || "research");
        const claimedTask = await supabaseFetch(
          `/rest/v1/project_tasks?id=eq.${openTask.id}&status=in.(Pending,Assigned)`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Prefer: "return=representation" },
            body: JSON.stringify({ status: "In Progress", updated_at: new Date().toISOString() }),
          },
          true,
        );
        const claimedRows = Array.isArray(claimedTask.data) ? claimedTask.data : [];
        if (!claimedRows.length) {
          return jsonResponse({ error: "This project is already running.", code: "busy" }, 429, origin);
        }
        const wantsApp = assignee === "engineering" && /app|website|prototype|page/i.test(`${openTask.title} ${openTask.instructions} ${project.brief}`);
        const worker = await callCompleteModel(
          ownerId,
          reservationId,
          assignee,
          `${BUSINESS_CONTEXT} ${PERSONAS[assignee] || ""} You are doing one assigned task. Return JSON only: {"summary":"","deliverable_title":"","deliverable_kind":"document|code|app|plan","deliverable_body":"","handoff_to":""}. If you build an app, deliverable_kind must be app and deliverable_body must be one complete HTML file. Do not claim the task is completed.`,
          `${shared}\n\nYour task: ${openTask.title}\n${openTask.instructions}\nReview notes: ${openTask.review_notes || "none"}`,
          wantsApp ? 6000 : 3000,
        );
        if (worker.code === "daily_budget" || worker.code === "lifetime_budget") {
          await supabaseFetch(`/rest/v1/project_tasks?id=eq.${openTask.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "Assigned", updated_at: new Date().toISOString() }),
          }, true);
          await pauseProjectForBudget(projectId, worker.code);
          return budgetPausedResponse(worker.code, origin);
        }
        const parsed = worker.ok && !worker.truncated ? extractJsonObject(worker.text) : null;
        const handoff = String(parsed?.handoff_to || "");
        const bodyText = String(parsed?.deliverable_body || "").trim();
        const kind = ["plan", "document", "code", "app"].includes(String(parsed?.deliverable_kind))
          ? String(parsed?.deliverable_kind)
          : (wantsApp ? "app" : "document");
        const complete = !!parsed && !!bodyText && !worker.truncated && !jsonLooksTruncated(worker.text) &&
          !((kind === "app" || kind === "code") && appLooksTruncated(bodyText));
        if (handoff && VALID_ASSIGNEES.has(handoff) && handoff !== assignee && parsed && !worker.truncated) {
          await supabaseFetch(`/rest/v1/project_tasks?id=eq.${openTask.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              assignee_slug: handoff,
              status: "Assigned",
              result_summary: String(parsed.summary || "Handed to another employee."),
              updated_at: new Date().toISOString(),
            }),
          }, true);
          await logEvent(projectId, ownerId, "handoff", `${assignee} handed this task to ${handoff}.`, String(openTask.id), assignee);
        } else if (!complete) {
          await supabaseFetch(`/rest/v1/project_tasks?id=eq.${openTask.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: "Assigned",
              result_summary: "The draft was cut off before it finished. Tap Continue to try again.",
              updated_at: new Date().toISOString(),
            }),
          }, true);
          await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: "Paused",
              pause_reason: "A deliverable was cut off before it finished. Tap Continue to try again.",
              step_count: stepCount,
              updated_at: new Date().toISOString(),
            }),
          }, true);
          await logEvent(projectId, ownerId, "truncated", `${assignee} returned an incomplete deliverable, so it was not marked complete.`, String(openTask.id), assignee);
        } else {
          await supabaseFetch("/rest/v1/deliverables", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              project_id: projectId,
              task_id: openTask.id,
              owner_id: ownerId,
              kind,
              title: String(parsed?.deliverable_title || openTask.title).slice(0, 120),
              body: bodyText,
              mime_type: kind === "app" || kind === "code" ? "text/html" : "text/plain",
              created_by_slug: assignee,
            }),
          }, true);
          await supabaseFetch(`/rest/v1/project_tasks?id=eq.${openTask.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: "Review",
              result_summary: String(parsed?.summary || "Deliverable saved and waiting for review."),
              updated_at: new Date().toISOString(),
            }),
          }, true);
          await logEvent(projectId, ownerId, "deliverable", `${assignee} saved a deliverable for review.`, String(openTask.id), assignee);
          await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "In Progress", step_count: stepCount, pause_reason: null, updated_at: new Date().toISOString() }),
          }, true);
        }
      } else if (reviewTask) {
        const reviewer = String(reviewTask.assignee_slug) === "ceo" ? "research" : "ceo";
        const related = deliverables.filter((item) => item.task_id === reviewTask.id);
        const review = await callCompleteModel(
          ownerId,
          reservationId,
          reviewer,
          `${BUSINESS_CONTEXT} You are reviewing a teammate's saved deliverable. Return JSON only: {"decision":"approve|revise","notes":""}. Approve only if the saved deliverable actually addresses the task. Do not claim you deployed anything.`,
          `${shared}\n\nTask under review: ${reviewTask.title}\nDeliverable:\n${related.map((item) => item.body).join("\n\n").slice(0, 4000)}`,
          1200,
        );
        if (review.code === "daily_budget" || review.code === "lifetime_budget") {
          await pauseProjectForBudget(projectId, review.code);
          return budgetPausedResponse(review.code, origin);
        }
        const parsed = review.ok && !review.truncated ? extractJsonObject(review.text) : null;
        if (!parsed || review.truncated) {
          await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: "Paused",
              pause_reason: "The review was cut off before it finished. Tap Continue to try again.",
              updated_at: new Date().toISOString(),
            }),
          }, true);
        } else {
          const approve = String(parsed.decision || "") === "approve" && related.length > 0;
          await supabaseFetch(`/rest/v1/project_tasks?id=eq.${reviewTask.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: approve ? "Completed" : "Assigned",
              review_notes: String(parsed.notes || review.text).slice(0, 1000),
              updated_at: new Date().toISOString(),
            }),
          }, true);
          await logEvent(
            projectId,
            ownerId,
            approve ? "approved" : "revise",
            approve ? `${reviewer} approved the saved deliverable.` : `${reviewer} asked for a revision.`,
            String(reviewTask.id),
            reviewer,
          );
          await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "Review", step_count: stepCount, updated_at: new Date().toISOString() }),
          }, true);
        }
      } else {
        const unfinished = tasks.some((task) => String(task.status) !== "Completed");
        await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: unfinished ? "Failed" : "Completed",
            step_count: stepCount,
            updated_at: new Date().toISOString(),
          }),
        }, true);
      }
    }
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "Project step failed.";
    return jsonResponse({ error: messageText }, 500, origin);
  } finally {
    if (reservationId) await endBudgetTurn(ownerId, reservationId);
    await releaseProjectStep(ownerId, projectId);
  }

  const fresh = await supabaseFetch(`/rest/v1/projects?id=eq.${projectId}&select=*`, { method: "GET" }, true);
  return jsonResponse({ ok: true, project: Array.isArray(fresh.data) ? fresh.data[0] : null }, 200, origin);
}

async function handleProjectAction(body: Json, ownerId: string, origin: string | null) {
  if (body.action === "start_project") {
    const title = typeof body.title === "string" ? body.title : "";
    const brief = typeof body.brief === "string" ? body.brief : title;
    if (!brief.trim()) return jsonResponse({ error: "Describe the project first." }, 400, origin);
    return await startProject(ownerId, title || brief.slice(0, 80), brief, origin);
  }
  if (body.action === "run_step") {
    if (typeof body.project_id !== "string") return jsonResponse({ error: "Missing project." }, 400, origin);
    return await runProjectStep(ownerId, body.project_id, origin, body.resume === true);
  }
  if (body.action === "record_checks") {
    if (typeof body.deliverable_id !== "string" || !body.results || typeof body.results !== "object") {
      return jsonResponse({ error: "Missing check results." }, 400, origin);
    }
    await supabaseFetch(`/rest/v1/deliverables?id=eq.${body.deliverable_id}&owner_id=eq.${ownerId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ check_results: body.results }),
    }, true);
    return jsonResponse({ ok: true }, 200, origin);
  }
  if (body.action === "autonomy_status") {
    return jsonResponse(await readAutonomyStatus(ownerId), 200, origin);
  }
  if (body.action === "set_autonomy") {
    const enabled = body.enabled === true;
    await upsertAutonomyState(ownerId, enabled
      ? { enabled: true, paused: false, halt_reason: null }
      : { enabled: false, paused: true });
    return jsonResponse(await readAutonomyStatus(ownerId), 200, origin);
  }
  if (body.action === "pause_autonomy") {
    await upsertAutonomyState(ownerId, { paused: true });
    return jsonResponse(await readAutonomyStatus(ownerId), 200, origin);
  }
  if (body.action === "resume_autonomy") {
    await upsertAutonomyState(ownerId, { paused: false, enabled: true });
    return jsonResponse(await readAutonomyStatus(ownerId), 200, origin);
  }
  return jsonResponse({ error: "Unknown action." }, 400, origin);
}

function providerOutOfCredit(status: number, payload: unknown): boolean {
  if (status === 402) return true;
  const text = JSON.stringify(payload || {}).toLowerCase();
  return /insufficient credits|out of credits|payment required|credit balance|exceeded your current quota/.test(text);
}

function pickHuddleResponders(requested: unknown): string[] {
  const allowed = new Set(["technology", "engineering", "marketing", "finance", "research", "hr", "legal"]);
  const picked: string[] = [];
  if (Array.isArray(requested)) {
    for (const item of requested) {
      const slug = String(item || "");
      if (allowed.has(slug) && !picked.includes(slug)) picked.push(slug);
    }
  }
  for (const slug of ["research", "marketing", "engineering"]) {
    if (picked.length < 2 && !picked.includes(slug)) picked.push(slug);
  }
  return picked.slice(0, 3);
}

async function upsertAutonomyState(ownerId: string, patch: Json) {
  const existing = await supabaseFetch(`/rest/v1/autonomy_state?owner_id=eq.${ownerId}&select=owner_id`, { method: "GET" }, true);
  const rows = Array.isArray(existing.data) ? existing.data : [];
  const body = { ...patch, owner_id: ownerId, updated_at: new Date().toISOString() };
  if (!rows.length) {
    await supabaseFetch("/rest/v1/autonomy_state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }, true);
    return;
  }
  await supabaseFetch(`/rest/v1/autonomy_state?owner_id=eq.${ownerId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, true);
}

async function readAutonomyStatus(ownerId: string) {
  const stateRes = await supabaseFetch(`/rest/v1/autonomy_state?owner_id=eq.${ownerId}&select=*`, { method: "GET" }, true);
  const state = Array.isArray(stateRes.data) ? stateRes.data[0] as Json : null;
  const acctRes = await supabaseFetch(`/rest/v1/usage_accounts?owner_id=eq.${ownerId}&select=*`, { method: "GET" }, true);
  const acct = Array.isArray(acctRes.data) ? acctRes.data[0] as Json : null;
  const cfgRes = await supabaseFetch("/rest/v1/hq_config?id=eq.1&select=lifetime_budget_usd,daily_budget_usd,daily_message_cap", { method: "GET" }, true);
  const cfg = Array.isArray(cfgRes.data) ? cfgRes.data[0] as Json : null;
  const lifetimeBudget = Number(cfg?.lifetime_budget_usd || 19);
  const dailyBudget = Number(cfg?.daily_budget_usd || 1.5);
  const lifetimeSpent = Number(acct?.lifetime_spent_usd || 0);
  const dailySpent = Number(acct?.daily_spent_usd || 0);
  return {
    ok: true,
    enabled: state ? state.enabled !== false : true,
    paused: state ? state.paused === true : false,
    halt_reason: state?.halt_reason || null,
    last_huddle_at: state?.last_huddle_at || null,
    autonomous_projects_today: Number(state?.autonomous_projects_today || 0),
    lifetime_budget_usd: lifetimeBudget,
    daily_budget_usd: dailyBudget,
    lifetime_spent_usd: lifetimeSpent,
    daily_spent_usd: dailySpent,
    lifetime_remaining_usd: Math.max(0, lifetimeBudget - lifetimeSpent),
    daily_remaining_usd: Math.max(0, dailyBudget - dailySpent),
    daily_message_cap: Number(cfg?.daily_message_cap || 300),
    daily_messages: Number(acct?.daily_messages || 0),
  };
}

async function haltAutonomy(ownerId: string, reason: string) {
  await upsertAutonomyState(ownerId, { halt_reason: reason, paused: true });
}

async function handleAutonomyTick(req: Request, origin: string | null) {
  const secret = req.headers.get("x-autonomy-secret") || "";
  const matchRes = await supabaseFetch("/rest/v1/rpc/hq_autonomy_secret_matches", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_secret: secret }),
  }, true);
  if (matchRes.data !== true) {
    return jsonResponse({ error: "Autonomy tick is not authorized." }, 401, origin);
  }

  const ownerRes = await supabaseFetch("/rest/v1/hq_owners?select=user_id&limit=1", { method: "GET" }, true);
  const owner = Array.isArray(ownerRes.data) ? ownerRes.data[0] as Json : null;
  if (!owner?.user_id) return jsonResponse({ error: "Owner is not set up." }, 500, origin);
  const ownerId = String(owner.user_id);

  const status = await readAutonomyStatus(ownerId);
  if (!status.enabled || status.paused || status.halt_reason) {
    return jsonResponse({ ok: true, skipped: true, reason: status.halt_reason || (status.paused ? "paused" : "off") }, 200, origin);
  }

  const stateRes = await supabaseFetch(`/rest/v1/autonomy_state?owner_id=eq.${ownerId}&select=*`, { method: "GET" }, true);
  const state = Array.isArray(stateRes.data) ? stateRes.data[0] as Json : null;
  const last = state?.last_huddle_at ? Date.parse(String(state.last_huddle_at)) : 0;
  const huddleDue = !last || Date.now() - last >= 55 * 60 * 1000;

  if (huddleDue) {
    const huddle = await runTeamHuddle(ownerId);
    return jsonResponse(huddle, huddle.ok === false && huddle.code ? 429 : 200, origin);
  }

  const projectRes = await supabaseFetch(
    `/rest/v1/projects?owner_id=eq.${ownerId}&status=in.(Pending,Assigned,In Progress,Review,Paused)&select=id,status,pause_reason&order=updated_at.asc&limit=1`,
    { method: "GET" },
    true,
  );
  let project = Array.isArray(projectRes.data) ? projectRes.data[0] as Json : null;
  if (!project?.id) {
    const wrapRes = await supabaseFetch(
      `/rest/v1/projects?owner_id=eq.${ownerId}&status=eq.Failed&wrapup_done=eq.false&pause_reason=ilike.*step limit*&select=id,status,pause_reason&order=updated_at.asc&limit=1`,
      { method: "GET" },
      true,
    );
    project = Array.isArray(wrapRes.data) ? wrapRes.data[0] as Json : null;
  }
  if (!project?.id) return jsonResponse({ ok: true, skipped: true, reason: "no_open_project" }, 200, origin);

  const step = await runProjectStep(
    ownerId,
    String(project.id),
    origin,
    String(project.status) === "Paused" || String(project.status) === "Failed",
  );
  const stepBody = await step.json() as Json;
  if (stepBody.code === "daily_budget" || stepBody.code === "lifetime_budget") {
    await haltAutonomy(ownerId, String(stepBody.error || "The AI budget is used up."));
  }
  return jsonResponse({ ok: true, advanced_project: project.id, step: stepBody }, 200, origin);
}

async function runTeamHuddle(ownerId: string) {
  const beginRes = await supabaseFetch("/rest/v1/rpc/hq_begin_autonomy_turn", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_owner_id: ownerId }),
  }, true);
  const begin = beginRes.data as Json;
  if (!beginRes.ok || !begin?.ok) {
    const code = String(begin?.code || "limit");
    if (code === "daily_budget" || code === "lifetime_budget" || code === "daily_message_cap") {
      await haltAutonomy(ownerId, code === "daily_message_cap" ? "Today's message limit is used up." : "The AI budget is used up.");
    }
    return { ok: false, code, error: "Autonomous huddle skipped." };
  }

  const reservationId = String(begin.reservation_id);
  let huddleCost = 0;
  try {
    const roomRes = await supabaseFetch(`/rest/v1/chat_rooms?owner_id=eq.${ownerId}&select=id`, { method: "GET" }, true);
    const room = Array.isArray(roomRes.data) ? roomRes.data[0] as Json : null;
    if (!room?.id) throw new Error("Owner room is not set up yet.");

    const historyRes = await supabaseFetch(
      `/rest/v1/chat_messages?owner_id=eq.${ownerId}&select=sender_type,employee_slug,body,created_at&order=created_at.desc&limit=12`,
      { method: "GET" },
      true,
    );
    const history = (Array.isArray(historyRes.data) ? historyRes.data as Json[] : []).reverse();
    const projectRes = await supabaseFetch(
      `/rest/v1/projects?owner_id=eq.${ownerId}&select=title,status,brief&order=updated_at.desc&limit=6`,
      { method: "GET" },
      true,
    );
    const projects = Array.isArray(projectRes.data) ? projectRes.data as Json[] : [];
    const stateRes = await supabaseFetch(`/rest/v1/autonomy_state?owner_id=eq.${ownerId}&select=*`, { method: "GET" }, true);
    const state = Array.isArray(stateRes.data) ? stateRes.data[0] as Json : {};
    const today = new Date().toISOString().slice(0, 10);
    const projectsToday = String(state.autonomous_project_date || "") === today ? Number(state.autonomous_projects_today || 0) : 0;

    const recentTopics = await recentHuddleTopics(ownerId);
    const openBlocks = await openOwnerBlocks(ownerId);
    const context = [
      "Highland Hub goals: help the owner grow a useful Highland Lakes marketplace, keep work practical, and only describe work saved in HQ.",
      "Recent chat:",
      ...history.map((row) => `- ${row.sender_type}${row.employee_slug ? "/" + row.employee_slug : ""}: ${String(row.body || "").slice(0, 240)}`),
      "Open projects:",
      ...(projects.length ? projects.map((project) => `- ${project.title} [${project.status}]`) : ["- none"]),
      "Huddle topics from the last 24 hours. Do not repeat or nearly repeat any of these:",
      ...(recentTopics.length ? recentTopics.map((topic) => `- ${topic}`) : ["- none"]),
      "Items already waiting on Mud. Do not huddle these again until the owner replies:",
      ...(openBlocks.length ? openBlocks.map((block) => `- ${block.topic}: ${block.needs}`) : ["- none"]),
      `Autonomous projects already started today: ${projectsToday} of 3. Owner-started projects do not count toward that limit.`,
      "If work is blocked on prices, approvals, or another owner decision, set needs_mud to one clear list of what Mud must provide, pick a different unblocked topic, and do not start a project for the blocked item.",
    ].join("\n");

    const ceo = await callCompleteModel(
      ownerId,
      reservationId,
      "ceo",
      `${BUSINESS_CONTEXT} You are HUB CEO running an autonomous team huddle. Return JSON only: {"topic":"","opening":"","responders":["research","marketing"],"start_project":false,"project_title":"","project_brief":"","needs_mud":""}. Pick one useful topic that is not a repeat or near-repeat of the last 24 hours of huddle topics. Choose 2 or 3 responders from technology, engineering, marketing, finance, research, hr, legal. Set start_project true only if a small internal HQ project would help and fewer than 3 autonomous projects started today. If something is blocked on the owner, put the exact missing prices, approvals, or decisions in needs_mud and choose other unblocked work. Do not email anyone, post outside HQ, change the website, or spend money. Do not invent budget caps.`,
      context,
      500,
    );
    huddleCost += Number(ceo.cost || 0);
    if (providerOutOfCredit(Number(ceo.httpStatus || 0), ceo.payload)) {
      await haltAutonomy(ownerId, "A provider reported that its credit is used up.");
      return { ok: false, code: "provider_credit", error: "A provider is out of credit. Autonomous work is stopped." };
    }
    if (!ceo.ok || !ceo.text) {
      return { ok: false, error: "The CEO could not open the huddle.", cost_usd: huddleCost };
    }
    const plan = extractJsonObject(ceo.text) || {};
    let topic = String(plan.topic || "What should the team improve next for Highland Hub?").slice(0, 180);
    const blockedTopics = [...recentTopics, ...openBlocks.map((block) => String(block.topic))];
    if (topicRepeatsAny(topic, blockedTopics)) {
      topic = freshHuddleTopic(blockedTopics);
      plan.start_project = false;
    }
    const opening = String(plan.opening || ceo.text || topic).slice(0, 700);
    const responders = pickHuddleResponders(plan.responders);
    const needsMud = String(plan.needs_mud || "").trim();
    if (needsMud && !openBlocks.some((block) => topicRepeatsAny(needsMud, [String(block.needs), String(block.topic)]))) {
      await postChat(String(room.id), ownerId, "system", null, `Needs Mud: ${needsMud.slice(0, 500)}`);
      await supabaseFetch("/rest/v1/autonomy_blocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner_id: ownerId, topic: topic.slice(0, 180), needs: needsMud.slice(0, 500) }),
      }, true);
    }

    await postChat(String(room.id), ownerId, "system", null, `Autonomous team huddle: ${topic}`);
    await postChat(String(room.id), ownerId, "employee", "ceo", opening);

    const replies = [`HUB CEO: ${opening}`];
    for (const slug of responders) {
      const reply = await callCompleteModel(
        ownerId,
        reservationId,
        slug,
        `${BUSINESS_CONTEXT} ${PERSONAS[slug] || ""} You are in an autonomous team huddle. Reply in 2 to 4 short sentences to your teammates. Do not claim you emailed anyone, changed the website, or spent money.`,
        `Huddle topic: ${topic}\n\n${replies.join("\n\n")}`,
        350,
      );
      huddleCost += Number(reply.cost || 0);
      if (providerOutOfCredit(Number(reply.httpStatus || 0), reply.payload)) {
        await haltAutonomy(ownerId, "A provider reported that its credit is used up.");
        return { ok: false, code: "provider_credit", error: "A provider is out of credit. Autonomous work is stopped.", cost_usd: huddleCost };
      }
      const text = (reply.text || "I could not add a reply just now.").slice(0, 700);
      await postChat(String(room.id), ownerId, "employee", slug, text);
      replies.push(`${slug}: ${text}`);
    }

    let startedProject: string | null = null;
    const wantsProject = plan.start_project === true && projectsToday < 3;
    const brief = String(plan.project_brief || "").trim();
    if (wantsProject && brief) {
      const title = String(plan.project_title || brief).slice(0, 80);
      const created = await startProject(ownerId, title, brief.slice(0, 2000), null, "autonomy");
      const createdBody = await created.json() as Json;
      if (createdBody.project_id) {
        startedProject = String(createdBody.project_id);
        await upsertAutonomyState(ownerId, {
          autonomous_project_date: today,
          autonomous_projects_today: projectsToday + 1,
        });
        await postChat(String(room.id), ownerId, "system", null, `Autonomous project started: ${title}. The scheduler will continue it.`);
      }
    }

    await upsertAutonomyState(ownerId, { last_huddle_at: new Date().toISOString() });
    await logEventlessHuddle(ownerId, topic, huddleCost);
    return {
      ok: true,
      huddle: true,
      topic,
      responders,
      started_project: startedProject,
      cost_usd: huddleCost,
    };
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "Huddle failed.";
    return { ok: false, error: messageText, cost_usd: huddleCost };
  } finally {
    await endBudgetTurn(ownerId, reservationId);
  }
}

async function postChat(roomId: string, ownerId: string, senderType: string, employeeSlug: string | null, body: string) {
  await supabaseFetch("/rest/v1/chat_messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      room_id: roomId,
      owner_id: ownerId,
      sender_type: senderType,
      employee_slug: employeeSlug,
      body,
    }),
  }, true);
}

async function logEventlessHuddle(ownerId: string, topic: string, cost: number) {
  await supabaseFetch("/rest/v1/chat_messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      room_id: (await ownerRoomId(ownerId)),
      owner_id: ownerId,
      sender_type: "system",
      body: `Autonomous team huddle finished. Cost about $${cost.toFixed(4)}.`,
    }),
  }, true);
}

async function ownerRoomId(ownerId: string) {
  const roomRes = await supabaseFetch(`/rest/v1/chat_rooms?owner_id=eq.${ownerId}&select=id`, { method: "GET" }, true);
  const room = Array.isArray(roomRes.data) ? roomRes.data[0] as Json : null;
  return room?.id;
}

function topicTokens(topic: string): string[] {
  const stop = new Set(["the", "and", "for", "with", "from", "that", "this", "into"]);
  return (topic.toLowerCase().match(/[a-z0-9]+/g) || []).filter((token) => token.length > 2 && !stop.has(token));
}

function topicsAreNearRepeat(left: string, right: string): boolean {
  const a = [...new Set(topicTokens(left))];
  const b = new Set(topicTokens(right));
  if (!a.length || !b.size) return false;
  const shared = a.filter((token) => b.has(token)).length;
  return shared / Math.min(a.length, b.size) >= 0.6;
}

function topicRepeatsAny(topic: string, previous: string[]): boolean {
  return previous.some((item) => topicsAreNearRepeat(topic, item));
}

function freshHuddleTopic(previous: string[]): string {
  const candidates = [
    "Review saved HQ deliverables and name the next unblocked improvement",
    "Check whether open project tasks are stuck and what the team can finish without the owner",
    "List customer-app gaps the team can fix from saved prototypes",
    "Summarize completed HQ work and the next practical internal task",
  ];
  return candidates.find((topic) => !topicRepeatsAny(topic, previous)) || candidates[0];
}

async function recentHuddleTopics(ownerId: string): Promise<string[]> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const res = await supabaseFetch(
    `/rest/v1/chat_messages?owner_id=eq.${ownerId}&sender_type=eq.system&created_at=gte.${since}&select=body&order=created_at.desc&limit=40`,
    { method: "GET" },
    true,
  );
  const rows = Array.isArray(res.data) ? res.data as Json[] : [];
  return rows
    .map((row) => String(row.body || ""))
    .filter((body) => body.startsWith("Autonomous team huddle: "))
    .map((body) => body.slice("Autonomous team huddle: ".length));
}

async function openOwnerBlocks(ownerId: string): Promise<Json[]> {
  const res = await supabaseFetch(
    `/rest/v1/autonomy_blocks?owner_id=eq.${ownerId}&resolved_at=is.null&select=topic,needs,created_at&order=created_at.desc`,
    { method: "GET" },
    true,
  );
  return Array.isArray(res.data) ? res.data as Json[] : [];
}

async function resolveOwnerBlocks(ownerId: string) {
  await supabaseFetch(`/rest/v1/autonomy_blocks?owner_id=eq.${ownerId}&resolved_at=is.null`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resolved_at: new Date().toISOString() }),
  }, true);
}

async function redesignSourceNotes(ownerId: string, title: string, brief: string): Promise<string[]> {
  if (!/redesign|customer app|shopping/i.test(`${title} ${brief}`)) return [];
  const res = await supabaseFetch(
    `/rest/v1/deliverables?owner_id=eq.${ownerId}&kind=eq.app&select=title,body,created_at&order=created_at.desc&limit=12`,
    { method: "GET" },
    true,
  );
  const rows = Array.isArray(res.data) ? res.data as Json[] : [];
  const wanted = rows.filter((row) => /Customer Shopping App Prototype|Multilingual App/i.test(String(row.title)));
  return wanted.slice(0, 2).map((row) => `Source prototype ${row.title}:\n${String(row.body).slice(0, 3500)}`);
}

async function wrapUpProject(ownerId: string, reservationId: string, project: Json, tasks: Json[], deliverables: Json[]) {
  const summary = [
    `Project: ${project.title}`,
    `Owner request: ${project.brief}`,
    "Tasks:",
    ...tasks.map((task) => `- ${task.title} [${task.status}]`),
    "Saved deliverables:",
    ...deliverables.map((item) => `- ${item.title}: ${String(item.body).slice(0, 280)}`),
  ].join("\n");
  const ceo = await callCompleteModel(
    ownerId,
    reservationId,
    "ceo",
    `${BUSINESS_CONTEXT} You are HUB CEO wrapping up a project that reached its step limit. Return JSON only: {"summary":"","deliverable_title":"","deliverable_body":""}. Summarize what is done and what is left. Do not claim the owner approved anything. Do not email anyone or change the website.`,
    summary,
    900,
  );
  const parsed = ceo.ok && !ceo.truncated ? extractJsonObject(ceo.text) : null;
  const body = String(parsed?.deliverable_body || parsed?.summary || "").trim();
  if (!body) return { ok: false };
  await supabaseFetch("/rest/v1/deliverables", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project_id: project.id,
      owner_id: ownerId,
      kind: "document",
      title: String(parsed?.deliverable_title || "CEO wrap-up").slice(0, 120),
      body,
      mime_type: "text/plain",
      created_by_slug: "ceo",
    }),
  }, true);
  await supabaseFetch(`/rest/v1/projects?id=eq.${project.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      status: "Completed",
      pause_reason: "Wrapped up at the step limit.",
      wrapup_done: true,
      updated_at: new Date().toISOString(),
    }),
  }, true);
  await logEvent(String(project.id), ownerId, "wrapup", "The CEO saved a wrap-up of what is done and what is left.", undefined, "ceo");
  return { ok: true };
}
