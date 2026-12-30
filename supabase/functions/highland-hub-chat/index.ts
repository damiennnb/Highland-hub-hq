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

    const body = await req.json() as { message?: unknown };
    if (typeof body.message !== "string") {
      return jsonResponse({ error: "Type a message first." }, 400, origin);
    }
    const message = body.message.trim();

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
            await settleCall(estimated, firstCost, usage.inputTokens, usage.outputTokens);
            reservedOk = false;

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
                await settleCall(retryEstimate, retryCost, usage.inputTokens, usage.outputTokens);
                reservedOk = false;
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
                p_actual_cost_usd: actualCost,
                p_model_id: modelId || "unknown",
                p_provider_label: providerLabel,
                p_gateway: pricing?.gateway || "openrouter",
                p_input_tokens: inputTokens,
                p_output_tokens: outputTokens,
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
