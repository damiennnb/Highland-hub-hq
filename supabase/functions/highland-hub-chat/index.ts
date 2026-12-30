// Highland Hub HQ group-chat Edge Function.
// verify_jwt should stay true. The function also checks the caller is the owner.
// Secrets used: OPENAI_API_KEY, plus the built-in Supabase URL and keys.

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
  "Do not claim that Cohere, Anthropic, xAI, Google, Perplexity, Mistral, or DeepSeek are connected.",
  "All employee replies currently come from one shared model.",
].join(" ");

type Json = Record<string, unknown>;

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

function costUsd(inputTokens: number, outputTokens: number, inputRate: number, outputRate: number) {
  return (inputTokens * inputRate + outputTokens * outputRate) / 1_000_000;
}

function extractOutputText(payload: Json): string {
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

    const historyRes = await supabaseFetch(
      `/rest/v1/chat_messages?owner_id=eq.${user.id}&room_id=eq.${room.id}&select=sender_type,employee_slug,body,created_at&order=created_at.desc&limit=${Number(config.history_limit || 10)}`,
      { method: "GET" },
      true,
    );
    const history = (Array.isArray(historyRes.data) ? historyRes.data as Json[] : []).reverse();

    const routed = routeMessage(message, Number(config.max_responders || 3));
    const maxResponders = Math.min(3, Number(config.max_responders || 3));
    const responders = routed.responders.slice(0, maxResponders);

    const historyText = history.map((row) => {
      const who = row.sender_type === "owner" ? "Owner" : String(row.employee_slug || "Employee");
      return `${who}: ${String(row.body || "")}`;
    }).join("\n");

    const inputRate = Number(config.input_usd_per_million || 0.10);
    const outputRate = Number(config.output_usd_per_million || 0.50);
    const maxOutput = Number(config.max_output_tokens || 500);
    const maxInput = Number(config.max_input_tokens || 8000);
    const estimatedInput = Math.min(maxInput, estimateTokens(BUSINESS_CONTEXT + historyText + message) + 400);
    const estimated = responders.length * costUsd(estimatedInput, maxOutput, inputRate, outputRate);

    const reserveRes = await supabaseFetch("/rest/v1/rpc/hq_reserve_chat_turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_owner_id: user.id, p_estimated_cost_usd: estimated }),
    }, true);
    const reserve = reserveRes.data as Json;
    if (!reserveRes.ok || !reserve?.ok) {
      const code = String(reserve?.code || "limit");
      const notices: Record<string, string> = {
        daily_message_cap: "Daily message limit reached. Try again tomorrow.",
        daily_budget: "Today's AI budget is used up. Try again tomorrow.",
        lifetime_budget: "The Highland Hub AI budget is used up.",
        busy: "The team is still answering the last message. Please wait.",
      };
      return jsonResponse({ error: notices[code] || "Usage limit reached.", code }, 429, origin);
    }

    const reservationId = String(reserve.reservation_id);
    let actualCost = 0;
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
        const system = [
          BUSINESS_CONTEXT,
          PERSONAS[employee.id],
          `Your name in the chat is ${employee.name}.`,
          "Reply in 2 to 5 short sentences.",
        ].join(" ");
        let userPrompt = `Recent chat:\n${historyText || "(no earlier messages)"}\n\nOwner just said:\n${message}`;
        if (turnReplies.length) {
          userPrompt += `\n\nEarlier replies in this turn:\n${turnReplies.join("\n")}`;
        }
        if (estimateTokens(system + userPrompt) > maxInput) {
          userPrompt = userPrompt.slice(-maxInput * 4);
        }

        const ai = await callOpenAI({
          model: String(config.model || "gpt-6-luna"),
          effort: String(config.reasoning_effort || "none"),
          maxOutputTokens: maxOutput,
          system,
          user: userPrompt,
        });

        const usage = (ai.payload.usage || {}) as Json;
        const inputTokens = Number(usage.input_tokens || 0);
        const outputTokens = Number(usage.output_tokens || 0);
        const reasoningTokens = Number(((usage.output_tokens_details || {}) as Json).reasoning_tokens || 0);
        const callCost = costUsd(inputTokens, outputTokens, inputRate, outputRate);
        actualCost += callCost;

        let text = extractOutputText(ai.payload);
        const incomplete = ai.payload.status === "incomplete";
        if (!ai.ok || !text) {
          text = incomplete
            ? "I could not finish a reply because the model ran out of output room. Please try again."
            : "I could not get a reply just now. Please try again.";
        }

        await supabaseFetch("/rest/v1/usage_ledger", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner_id: user.id,
            reservation_id: reservationId,
            message_id: ownerMessage.id,
            employee_slug: employee.id,
            model: String(config.model || "gpt-6-luna"),
            status: ai.ok && text ? "completed" : "failed",
            input_tokens: inputTokens,
            output_tokens: outputTokens,
            reasoning_tokens: reasoningTokens,
            estimated_cost_usd: estimated / responders.length,
            actual_cost_usd: callCost,
            error_text: ai.ok ? null : `openai_${ai.status}`,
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
        });
        turnReplies.push(`${employee.name}: ${text}`);
      }

      await supabaseFetch("/rest/v1/rpc/hq_finalize_chat_turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_owner_id: user.id,
          p_reservation_id: reservationId,
          p_actual_cost_usd: actualCost,
        }),
      }, true);

      return jsonResponse({
        ok: true,
        responders: responders.map((employee) => employee.id),
        used_fallback: routed.usedFallback,
        replies,
      }, 200, origin);
    } catch (error) {
      await supabaseFetch("/rest/v1/rpc/hq_finalize_chat_turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_owner_id: user.id,
          p_reservation_id: reservationId,
          p_actual_cost_usd: actualCost,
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
