/*
 * Highland Hub HQ — Independent Message Router
 *
 * Browser routing is no longer used for live chat. The Edge Function
 * repeats this same independent matching on the server.
 *
 * Node:
 *   node message-router.js
 */

(function (root, factory) {
  "use strict";

  const router = factory();

  if (typeof module !== "undefined" && module.exports) {
    module.exports = router;
  }

  if (root) {
    root.HighlandHubRouter = router;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MAX_RESPONDERS = 3;
  const FALLBACK_EMPLOYEE_ID = "research";

  const EMPLOYEES = [
    {
      id: "ceo",
      name: "HUB CEO",
      aliases: ["ceo", "chief", "boss"],
      keywords: [
        "company", "companies", "team", "teams", "business", "businesses", "decision", "decisions",
        "decide", "deciding", "everyone", "priority", "priorities", "strategy", "strategic",
        "direction", "goal", "goals", "plan", "plans", "planning", "leadership", "leader",
        "oversee", "overall", "big picture", "next step", "next steps", "what should we"
      ]
    },
    {
      id: "technology",
      name: "Product & Technology",
      aliases: ["product", "technology", "tech"],
      keywords: [
        "website", "websites", "site", "sites", "webpage", "app", "apps", "application",
        "iphone", "android", "mobile", "feature", "features", "product", "products",
        "technology", "tech", "login", "signup", "screen", "screens", "user flow",
        "dashboard", "page", "pages", "button", "prototype"
      ]
    },
    {
      id: "engineering",
      name: "Engineering",
      aliases: ["engineering", "engineer", "developer", "dev"],
      keywords: [
        "code", "coding", "bug", "bugs", "build", "building", "error", "errors", "technical",
        "fix", "fixing", "broken", "crash", "crashes", "deploy", "server", "api",
        "database", "github", "debug", "debugging", "outage", "slow"
      ]
    },
    {
      id: "marketing",
      name: "Marketing & Outreach",
      aliases: ["marketing", "marketer"],
      keywords: [
        "marketing", "advertise", "advertising", "advertisement", "ad", "ads", "social",
        "brand", "branding", "customer", "customers", "campaign", "campaigns", "outreach",
        "facebook", "instagram", "post", "posts", "audience", "promotion", "promote"
      ]
    },
    {
      id: "finance",
      name: "Sales & Finance",
      aliases: ["finance", "sales", "accountant"],
      keywords: [
        "money", "budget", "budgets", "cost", "costs", "price", "prices", "pricing",
        "revenue", "sale", "sales", "profit", "profits", "expense", "expenses",
        "invoice", "payment", "payments", "cheap", "expensive", "afford"
      ]
    },
    {
      id: "research",
      name: "Research & Intelligence",
      aliases: ["research", "researcher"],
      keywords: [
        "research", "find", "finding", "investigate", "investigation", "data", "market",
        "markets", "compare", "comparison", "look up", "lookup", "evidence", "fact",
        "facts", "survey", "competitor", "competitors", "trend", "trends", "analyze"
      ]
    },
    {
      id: "hr",
      name: "HR & Workplace Relations",
      aliases: ["hr", "human resources"],
      keywords: [
        "employee", "employees", "staff", "workplace", "hiring", "hire", "hired",
        "team", "teams", "team member", "people", "personnel", "onboarding", "schedule", "schedules",
        "conflict", "wellbeing", "well-being", "fairness", "manager"
      ]
    },
    {
      id: "legal",
      name: "Legal & Compliance Research",
      aliases: ["legal", "lawyer", "attorney", "counsel"],
      keywords: [
        "legal", "law", "laws", "lawyer", "contract", "contracts", "compliance",
        "risk", "risks", "permit", "permits", "liability", "regulation", "regulations",
        "policy", "policies", "terms", "privacy", "gdpr"
      ]
    }
  ];

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function containsTerm(message, term) {
    const pattern = new RegExp(
      "(^|[^\\p{L}\\p{N}_])" + escapeRegExp(term) + "(?=$|[^\\p{L}\\p{N}_])",
      "iu"
    );
    return pattern.test(message);
  }

  function tokens(message) {
    return message.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  }

  function stemMatch(messageTokens, term) {
    if (term.indexOf(" ") !== -1 || term.length < 4) return false;
    return messageTokens.some(function (token) {
      return token === term ||
        token === term + "s" ||
        token === term + "es" ||
        (token.indexOf(term) === 0 && token.length - term.length <= 3);
    });
  }

  function routeMessage(message, options) {
    const settings = options || {};
    const maxResponders =
      Number.isInteger(settings.maxResponders) && settings.maxResponders > 0
        ? Math.min(settings.maxResponders, EMPLOYEES.length)
        : MAX_RESPONDERS;

    if (typeof message !== "string" || message.trim().length === 0) {
      return {
        message: "",
        responders: [],
        usedFallback: false,
        maxResponders: maxResponders,
        error: "Message must be a non-empty string."
      };
    }

    const cleanMessage = message.trim();
    const messageTokens = tokens(cleanMessage);

    const scored = EMPLOYEES.map(function (employee, rosterIndex) {
      const matched = [];
      employee.aliases.forEach(function (alias) {
        if (containsTerm(cleanMessage, alias)) matched.push(alias);
      });
      employee.keywords.forEach(function (keyword) {
        if (containsTerm(cleanMessage, keyword) || stemMatch(messageTokens, keyword)) {
          matched.push(keyword);
        }
      });
      const unique = matched.filter(function (term, index) {
        return matched.indexOf(term) === index;
      });
      const aliasHit = employee.aliases.some(function (alias) {
        return containsTerm(cleanMessage, alias);
      });
      return {
        id: employee.id,
        name: employee.name,
        score: unique.length + (aliasHit ? 3 : 0),
        matchedKeywords: unique,
        rosterIndex: rosterIndex
      };
    }).filter(function (employee) {
      return employee.score > 0;
    });

    scored.sort(function (a, b) {
      return b.score - a.score || a.rosterIndex - b.rosterIndex;
    });

    let selected = scored.slice(0, maxResponders);
    let usedFallback = false;

    if (selected.length === 0) {
      const fallback = EMPLOYEES.filter(function (employee) {
        return employee.id === FALLBACK_EMPLOYEE_ID;
      })[0];
      selected = [{
        id: fallback.id,
        name: fallback.name,
        score: 0,
        matchedKeywords: [],
        rosterIndex: EMPLOYEES.indexOf(fallback)
      }];
      usedFallback = true;
    }

    return {
      message: cleanMessage,
      responders: selected.map(function (employee) {
        return {
          id: employee.id,
          name: employee.name,
          score: employee.score,
          matchedKeywords: employee.matchedKeywords
        };
      }),
      usedFallback: usedFallback,
      maxResponders: maxResponders
    };
  }

  function runSelfTests() {
    const tests = [
      { name: "No keyword match falls back to Research", message: "hello there", expected: ["research"], fallback: true },
      { name: "Single engineering match", message: "Please fix the bug", expected: ["engineering"], fallback: false },
      { name: "Three responders maximum", message: "company website code marketing money research employee legal", expectedIncludesMax: 3, fallback: false },
      { name: "Team matches CEO and HR", message: "Let's discuss the team", expectedIncludes: ["ceo", "hr"], fallback: false },
      { name: "Whole-word matching avoids partial matches", message: "The app is useful", expectedIncludes: ["technology"], fallback: false },
      { name: "Case-insensitive matching", message: "A BUG needs an ENGINEERING fix", expectedIncludes: ["engineering"], fallback: false },
      { name: "Plural and everyday engineering words", message: "The site keeps crashing and feels broken", expectedIncludes: ["engineering"], fallback: false },
      { name: "Addressing legal by role", message: "Hey lawyer, can we use this contract?", expectedIncludes: ["legal"], fallback: false },
      { name: "Casual money question", message: "Can we afford this if sales stay slow?", expectedIncludes: ["finance"], fallback: false },
      { name: "CEO is not required for routing", message: "Please hire two staff members", expectedIncludes: ["hr"], ceoRequired: false, fallback: false }
    ];

    const results = tests.map(function (test) {
      const actual = routeMessage(test.message);
      const actualIds = actual.responders.map(function (employee) { return employee.id; });
      let passed = actual.responders.length <= 3 && actual.usedFallback === test.fallback;
      if (test.expected) {
        passed = passed && JSON.stringify(actualIds) === JSON.stringify(test.expected);
      }
      if (test.expectedIncludes) {
        passed = passed && test.expectedIncludes.every(function (id) { return actualIds.indexOf(id) !== -1; });
      }
      if (test.expectedIncludesMax) {
        passed = passed && actualIds.length <= test.expectedIncludesMax && actualIds.length > 0;
      }
      if (test.ceoRequired === false) {
        passed = passed && actualIds.indexOf("ceo") === -1;
      }
      return { name: test.name, passed: passed, expected: test.expected || test.expectedIncludes || [], actual: actualIds, usedFallback: actual.usedFallback };
    });

    return {
      passed: results.filter(function (result) { return result.passed; }).length,
      failed: results.filter(function (result) { return !result.passed; }).length,
      results: results
    };
  }

  return {
    employees: EMPLOYEES,
    maxResponders: MAX_RESPONDERS,
    routeMessage: routeMessage,
    runSelfTests: runSelfTests
  };
});

if (
  typeof require !== "undefined" &&
  typeof module !== "undefined" &&
  require.main === module
) {
  const report = module.exports.runSelfTests();
  console.log("Highland Hub Router self-test:", report.passed, "passed,", report.failed, "failed");
  report.results.forEach(function (result) {
    console.log(
      (result.passed ? "PASS " : "FAIL ") + result.name +
      " | actual: " + result.actual.join(", ")
    );
  });
  if (report.failed > 0) process.exitCode = 1;
}
