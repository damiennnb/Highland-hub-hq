/*
 * Highland Hub HQ — Independent Message Router (simulation edition)
 *
 * Purpose:
 *   Select which employee roles should receive a message.
 *
 * Important:
 *   - This module does NOT call AI providers.
 *   - It does NOT let the CEO choose or veto responders.
 *   - It runs locally and costs nothing to test.
 *   - It is a prototype router, not a secure production service.
 *
 * Browser:
 *   <script src="message-router.js"></script>
 *   const result = HighlandHubRouter.routeMessage("Please fix this bug");
 *
 * Node:
 *   node message-router.js
 *   (runs the built-in self-tests)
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

  // Keep this order as the tie-breaker when employees have equal scores.
  // No employee, including the CEO, has authority over routing decisions.
  const EMPLOYEES = [
    {
      id: "ceo",
      name: "HUB CEO",
      keywords: ["company", "team", "business", "decision", "everyone"]
    },
    {
      id: "technology",
      name: "Product & Technology",
      keywords: ["website", "app", "technology", "feature", "product"]
    },
    {
      id: "engineering",
      name: "Engineering",
      keywords: ["code", "bug", "build", "error", "technical"]
    },
    {
      id: "marketing",
      name: "Marketing & Outreach",
      keywords: ["marketing", "advertise", "social", "brand", "customers"]
    },
    {
      id: "finance",
      name: "Sales & Finance",
      keywords: ["money", "budget", "cost", "price", "revenue"]
    },
    {
      id: "research",
      name: "Research & Intelligence",
      keywords: ["research", "find", "investigate", "data", "market"]
    },
    {
      id: "hr",
      name: "HR & Workplace Relations",
      keywords: ["employee", "staff", "workplace", "hiring", "team"]
    },
    {
      id: "legal",
      name: "Legal & Compliance Research",
      keywords: ["legal", "law", "contract", "compliance", "risk"]
    }
  ];

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function containsWholeKeyword(message, keyword) {
    const pattern = new RegExp(
      "(^|[^\\p{L}\\p{N}_])" +
        escapeRegExp(keyword) +
        "(?=$|[^\\p{L}\\p{N}_])",
      "iu"
    );

    return pattern.test(message);
  }

  /**
   * Select employees independently of the CEO.
   *
   * Returns:
   * {
   *   message: string,
   *   responders: [{ id, name, score, matchedKeywords }],
   *   usedFallback: boolean,
   *   maxResponders: number
   * }
   */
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

    const scored = EMPLOYEES.map(function (employee, rosterIndex) {
      const matchedKeywords = employee.keywords.filter(function (keyword) {
        return containsWholeKeyword(cleanMessage, keyword);
      });

      return {
        id: employee.id,
        name: employee.name,
        score: matchedKeywords.length,
        matchedKeywords: matchedKeywords,
        rosterIndex: rosterIndex
      };
    }).filter(function (employee) {
      return employee.score > 0;
    });

    // Highest keyword-match score first; roster order breaks ties.
    scored.sort(function (a, b) {
      return b.score - a.score || a.rosterIndex - b.rosterIndex;
    });

    let selected = scored.slice(0, maxResponders);
    let usedFallback = false;

    if (selected.length === 0) {
      const fallback = EMPLOYEES.find(function (employee) {
        return employee.id === FALLBACK_EMPLOYEE_ID;
      });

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

  // Placeholder replies are deliberately separate from routing.
  // Replace these with provider calls only after owner approval and backend work.
  function simulateReplies(routeResult) {
    if (!routeResult || !Array.isArray(routeResult.responders)) {
      return [];
    }

    return routeResult.responders.map(function (employee) {
      return {
        employeeId: employee.id,
        employeeName: employee.name,
        text: "I'm on it. This is a simulated reply for now.",
        simulated: true
      };
    });
  }

  function runSelfTests() {
    const tests = [
      {
        name: "No keyword match falls back to Research",
        message: "hello there",
        expected: ["research"],
        fallback: true
      },
      {
        name: "Single engineering match",
        message: "Please fix the bug",
        expected: ["engineering"],
        fallback: false
      },
      {
        name: "Three responders maximum, in relevance order",
        message: "company website code marketing money research employee legal",
        expected: ["ceo", "technology", "engineering"],
        fallback: false
      },
      {
        name: "Team matches CEO and HR",
        message: "Let's discuss the team",
        expected: ["ceo", "hr"],
        fallback: false
      },
      {
        name: "Whole-word matching avoids partial matches",
        message: "The app is useful",
        expected: ["technology"],
        fallback: false
      },
      {
        name: "Case-insensitive matching",
        message: "A BUG needs an ENGINEERING fix",
        expected: ["engineering"],
        fallback: false
      }
    ];

    const results = tests.map(function (test) {
      const actual = routeMessage(test.message);
      const actualIds = actual.responders.map(function (employee) {
        return employee.id;
      });

      const passed =
        JSON.stringify(actualIds) === JSON.stringify(test.expected) &&
        actual.usedFallback === test.fallback;

      return {
        name: test.name,
        passed: passed,
        expected: test.expected,
        actual: actualIds,
        usedFallback: actual.usedFallback
      };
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
    simulateReplies: simulateReplies,
    runSelfTests: runSelfTests
  };
});

// Run built-in tests when executed directly with Node.js.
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
      " | expected: " + result.expected.join(", ") +
      " | actual: " + result.actual.join(", ")
    );
  });

  if (report.failed > 0) {
    process.exitCode = 1;
  }
}
