/*
 * Highland Hub HQ — project runtime helpers
 *
 * Shared by the page and the committed tests.
 *
 * Node:
 *   node --test tests/phase1-review.test.mjs
 */

(function (root, factory) {
  "use strict";

  const runtime = factory();

  if (typeof module !== "undefined" && module.exports) {
    module.exports = runtime;
  }

  if (root) {
    root.HighlandHubRuntime = runtime;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PREVIEW_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';";

  const PREVIEW_PROBE = "<script>window.addEventListener('load',function(){parent.postMessage({type:'hh-check',title:document.title||'',text:(document.body&&document.body.innerText||'').slice(0,200),hasBody:!!document.body},'*');});window.addEventListener('error',function(e){parent.postMessage({type:'hh-check-error',message:String(e.message||'error')},'*');});<\/script>";

  function sandboxDocument(html) {
    const csp = "<meta http-equiv=\"Content-Security-Policy\" content=\"" + PREVIEW_CSP + "\">";
    // Always start a fresh document so the CSP is parsed before any generated markup,
    // including a crafted <head> or a script placed before the first real head tag.
    return "<!DOCTYPE html><html><head>" + csp + PREVIEW_PROBE + "</head><body>" + String(html || "") + "</body></html>";
  }

  function looksLikeWorkRequest(message) {
    return /\b(build|make|create|start|draft|write)\b/i.test(message) &&
      /\b(app|project|website|prototype|plan|document|page)\b/i.test(message);
  }

  function shouldOfferProject(message) {
    return looksLikeWorkRequest(String(message || ""));
  }

  function outputWasTruncated(payload) {
    if (!payload || typeof payload !== "object") return false;
    if (payload.status === "incomplete") return true;
    const details = payload.incomplete_details;
    if (details && (details.reason === "max_output_tokens" || details.reason === "length")) return true;
    const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
    if (!choice) return false;
    return choice.finish_reason === "length" || choice.native_finish_reason === "length";
  }

  function bracesBalanced(text) {
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escape) {
          escape = false;
        } else if (ch === "\\") {
          escape = true;
        } else if (ch === "\"") {
          inString = false;
        }
        continue;
      }
      if (ch === "\"") {
        inString = true;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth < 0) return false;
      }
    }
    return depth === 0 && !inString;
  }

  function jsonLooksTruncated(text) {
    const source = String(text || "");
    const start = source.indexOf("{");
    if (start < 0) return false;
    return !bracesBalanced(source.slice(start));
  }

  function appLooksTruncated(html) {
    const source = String(html || "");
    if (!source.trim()) return true;
    const openScripts = (source.match(/<script\b/gi) || []).length;
    const closeScripts = (source.match(/<\/script>/gi) || []).length;
    if (openScripts > closeScripts) return true;
    const looksLikeDocument = /<html[\s>]|<body[\s>]|<!doctype html/i.test(source);
    if (looksLikeDocument && !/<\/html>/i.test(source) && !/<\/body>/i.test(source)) return true;
    return false;
  }

  function deliverableIsComplete(kind, body, truncated) {
    if (truncated) return false;
    const text = String(body || "").trim();
    if (!text) return false;
    if (jsonLooksTruncated(text) && kind !== "app" && kind !== "code") return false;
    if ((kind === "app" || kind === "code") && appLooksTruncated(text)) return false;
    return true;
  }

  function projectCanContinue(project) {
    if (!project) return false;
    const status = String(project.status || "");
    if (status === "Completed") return false;
    if (status === "Failed" && /step limit/i.test(String(project.pause_reason || ""))) return false;
    return ["Pending", "Assigned", "In Progress", "Review", "Paused", "Failed"].includes(status);
  }

  function recoverStuckTasks(tasks, lockHeld) {
    if (lockHeld) return tasks.slice();
    return tasks.map(function (task) {
      if (String(task.status) === "In Progress") {
        return Object.assign({}, task, {
          status: "Assigned",
          result_summary: task.result_summary || "Recovered after an interrupted step."
        });
      }
      return task;
    });
  }

  function claimWouldRun(lockUntil, nowMs) {
    if (!lockUntil) return true;
    const until = Date.parse(lockUntil);
    if (Number.isNaN(until)) return true;
    return until <= nowMs;
  }

  return {
    PREVIEW_CSP: PREVIEW_CSP,
    sandboxDocument: sandboxDocument,
    looksLikeWorkRequest: looksLikeWorkRequest,
    shouldOfferProject: shouldOfferProject,
    outputWasTruncated: outputWasTruncated,
    jsonLooksTruncated: jsonLooksTruncated,
    appLooksTruncated: appLooksTruncated,
    deliverableIsComplete: deliverableIsComplete,
    projectCanContinue: projectCanContinue,
    recoverStuckTasks: recoverStuckTasks,
    claimWouldRun: claimWouldRun
  };
});
