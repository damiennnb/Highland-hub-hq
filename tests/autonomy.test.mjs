import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const autonomy = require("../autonomy-runtime.js");

test("provider credit failures stop autonomous work", () => {
  assert.equal(autonomy.providerOutOfCredit(402, {}), true);
  assert.equal(autonomy.providerOutOfCredit(500, { error: { message: "Insufficient credits" } }), true);
  assert.equal(autonomy.providerOutOfCredit(200, { choices: [] }), false);
});

test("a huddle uses two or three non-CEO responders", () => {
  assert.deepEqual(autonomy.pickHuddleResponders(["ceo", "marketing", "research", "legal", "hr"]), ["marketing", "research", "legal"]);
  assert.equal(autonomy.pickHuddleResponders(["research"]).length, 2);
  assert.equal(autonomy.pickHuddleResponders([]).includes("ceo"), false);
});

test("huddles are hourly and autonomous projects stop at three per day", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  assert.equal(autonomy.huddleIsDue(null, now), true);
  assert.equal(autonomy.huddleIsDue("2026-12-31T11:10:00Z", now), false);
  assert.equal(autonomy.huddleIsDue("2026-12-31T11:00:00Z", now), true);
  assert.equal(autonomy.canStartAutonomousProject(2, true, false, null), true);
  assert.equal(autonomy.canStartAutonomousProject(3, true, false, null), false);
  assert.equal(autonomy.canStartAutonomousProject(0, true, true, null), false);
});

test("huddle topics cannot near-repeat and a project wraps up at its step limit", () => {
  assert.equal(autonomy.topicsAreNearRepeat(
    "Finalize bilingual marketing copy and social posts",
    "Finalize bilingual social media assets",
  ), true);
  assert.equal(autonomy.topicsAreNearRepeat(
    "Finalize social posts",
    "Review saved HQ deliverables and name the next unblocked improvement",
  ), false);
  assert.equal(autonomy.topicRepeatsAny("Spanish Accessibility Implementation Review", [
    "Spanish Accessibility Implementation",
  ]), true);
  assert.equal(autonomy.projectNeedsWrapUp(30, 30, false), true);
  assert.equal(autonomy.projectNeedsWrapUp(12, 30, false), false);
  assert.equal(autonomy.projectNeedsWrapUp(30, 30, true), false);
});

test("committed scheduler SQL keeps secrets out of the repository", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261231030000_autonomous_team.sql", import.meta.url), "utf8");
  const fn = readFileSync(new URL("../supabase/functions/highland-hub-chat/index.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(sql, /lifetime_budget_usd = 19\.00/);
  assert.match(sql, /daily_budget_usd = 1\.50/);
  assert.match(sql, /daily_message_cap = 300/);
  assert.match(sql, /vault\.decrypted_secrets/);
  assert.match(sql, /\*\/10 \* \* \* \*/);
  const timeoutSql = readFileSync(new URL("../supabase/migrations/20261231031000_autonomy_cron_timeout.sql", import.meta.url), "utf8");
  assert.match(timeoutSql, /timeout_milliseconds := 150000/);
  assert.equal(/sk-|cron_secret\s*[:=]\s*'[^']+'/.test(sql), false);
  assert.match(fn, /x-autonomy-secret/);
  assert.match(fn, /hq_autonomy_secret_matches/);
  assert.match(fn, /Autonomous team huddle/);
  assert.match(fn, /action === "autonomy_tick"/);
  assert.match(page, /Autonomy: ON/);
  assert.match(page, /id="autonomyPause"/);
  assert.match(page, /budgetLabel/);
  const finishSql = readFileSync(new URL("../supabase/migrations/20270101220000_project_finish_and_huddle_topics.sql", import.meta.url), "utf8");
  assert.match(finishSql, /max_project_steps = 30/);
  assert.match(finishSql, /e9b2ae9b-a93d-4ae9-a3f1-3b5db2fa53ea/);
  assert.match(finishSql, /59d86017-6448-4074-81c4-891cc0fb5154/);
  assert.equal(finishSql.includes("lifetime_budget_usd"), false);
  assert.equal(finishSql.includes("daily_budget_usd"), false);
  assert.match(fn, /Needs Mud:/);
  assert.match(fn, /wrapUpProject/);
  assert.match(fn, /started_by/);
});
