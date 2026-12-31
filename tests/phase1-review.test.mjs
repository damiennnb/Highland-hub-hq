import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const runtime = require("../project-runtime.js");

const crafted = "<script>window.stolen = true</script><html><head><title>Bypass</title></head><body>Hi</body></html>";

test("preview CSP is the first content in a fresh document", () => {
  const wrapped = runtime.sandboxDocument(crafted);
  const cspAt = wrapped.indexOf("Content-Security-Policy");
  const generatedAt = wrapped.indexOf("window.stolen");
  assert.equal(wrapped.startsWith("<!DOCTYPE html><html><head><meta http-equiv=\"Content-Security-Policy\""), true);
  assert.ok(cspAt > 0);
  assert.ok(generatedAt > cspAt);
  assert.equal(wrapped.includes(crafted), true);
});

test("preview CSP is not inserted by replacing the first head tag", () => {
  const source = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.equal(source.includes("html.replace(/<head"), false);
  assert.match(source, /setAttribute\("sandbox", "allow-scripts"\)/);
  assert.equal(source.includes("allow-same-origin"), false);
});

test("chat work requests are offered, not started automatically", () => {
  assert.equal(runtime.shouldOfferProject("Please build a simple app for lake towns"), true);
  assert.equal(runtime.shouldOfferProject("What should we do next?"), false);
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const fn = readFileSync(new URL("../supabase/functions/highland-hub-chat/index.ts", import.meta.url), "utf8");
  assert.match(page, /Start this as a project/);
  assert.equal(page.includes("if (data.project_id)"), false);
  assert.equal(fn.includes("looksLikeWorkRequest(message)"), false);
  assert.equal(fn.includes("startProject(user.id, message.slice(0, 80), message, origin)"), false);
});

test("Continue is available for unfinished, paused, and interrupted projects", () => {
  assert.equal(runtime.projectCanContinue({ status: "Paused", pause_reason: "Today's AI budget is used up." }), true);
  assert.equal(runtime.projectCanContinue({ status: "In Progress" }), true);
  assert.equal(runtime.projectCanContinue({ status: "Failed", pause_reason: "A deliverable was cut off before it finished." }), true);
  assert.equal(runtime.projectCanContinue({ status: "Completed" }), false);
  assert.equal(runtime.projectCanContinue({ status: "Failed", pause_reason: "This project reached its step limit." }), false);
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(page, /continueBtn\.textContent = \"Continue\"/);
  assert.match(page, /resume: !!resume && i === 0/);
});

test("a free lock recovers stuck in-progress tasks and a held lock blocks a second run", () => {
  const recovered = runtime.recoverStuckTasks([
    { id: "1", status: "In Progress" },
    { id: "2", status: "Review" },
  ], false);
  assert.equal(recovered[0].status, "Assigned");
  assert.equal(recovered[1].status, "Review");
  const held = runtime.recoverStuckTasks([{ id: "1", status: "In Progress" }], true);
  assert.equal(held[0].status, "In Progress");
  assert.equal(runtime.claimWouldRun(null, Date.now()), true);
  assert.equal(runtime.claimWouldRun(new Date(Date.now() + 60_000).toISOString(), Date.now()), false);
  const sql = readFileSync(new URL("../supabase/migrations/20261231020000_project_step_lock.sql", import.meta.url), "utf8");
  assert.match(sql, /hq_claim_project_step/);
  assert.match(sql, /step_lock_until > now\(\)/);
  assert.match(sql, /status = 'In Progress'/);
  const fn = readFileSync(new URL("../supabase/functions/highland-hub-chat/index.ts", import.meta.url), "utf8");
  assert.match(fn, /hq_claim_project_step/);
  assert.match(fn, /status=in\.\(Pending,Assigned\)/);
});

test("truncated model output is detected and incomplete deliverables stay unfinished", () => {
  assert.equal(runtime.outputWasTruncated({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }), true);
  assert.equal(runtime.outputWasTruncated({ choices: [{ finish_reason: "length" }] }), true);
  assert.equal(runtime.outputWasTruncated({ choices: [{ finish_reason: "stop" }] }), false);
  assert.equal(runtime.jsonLooksTruncated("{\"tasks\":[{\"title\":\"Build\""), true);
  assert.equal(runtime.jsonLooksTruncated("{\"decision\":\"approve\",\"notes\":\"ok\"}"), false);
  assert.equal(runtime.appLooksTruncated("<!DOCTYPE html><html><body><h1>Towns</h1>"), true);
  assert.equal(runtime.appLooksTruncated("<!DOCTYPE html><html><body><h1>Towns</h1></body></html>"), false);
  assert.equal(runtime.deliverableIsComplete("app", "<html><body>cut", true), false);
  assert.equal(runtime.deliverableIsComplete("document", "A finished note.", false), true);
  const fn = readFileSync(new URL("../supabase/functions/highland-hub-chat/index.ts", import.meta.url), "utf8");
  assert.match(fn, /outputWasTruncated/);
  assert.match(fn, /finish_reason === \"length\"/);
  assert.match(fn, /status: \"Review\"/);
  assert.match(fn, /The draft was cut off before it finished/);
  assert.equal(fn.includes("status: \"Review\",\n                result_summary: String(parsed.summary"), false);
});
