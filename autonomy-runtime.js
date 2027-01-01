/*
 * Highland Hub HQ — autonomy helpers shared by tests.
 */

(function (root, factory) {
  "use strict";
  const runtime = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = runtime;
  if (root) root.HighlandHubAutonomy = runtime;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function providerOutOfCredit(status, payload) {
    if (Number(status) === 402) return true;
    const text = JSON.stringify(payload || {}).toLowerCase();
    return /insufficient credits|out of credits|payment required|credit balance|exceeded your current quota/.test(text);
  }

  function pickHuddleResponders(requested, ceoSlug) {
    const allowed = ["technology", "engineering", "marketing", "finance", "research", "hr", "legal"];
    const picked = [];
    (Array.isArray(requested) ? requested : []).forEach(function (slug) {
      const id = String(slug || "");
      if (id !== ceoSlug && allowed.includes(id) && !picked.includes(id)) picked.push(id);
    });
    const fallback = ["research", "marketing", "engineering"];
    fallback.forEach(function (slug) {
      if (picked.length < 2 && !picked.includes(slug)) picked.push(slug);
    });
    return picked.slice(0, 3);
  }

  function huddleIsDue(lastHuddleAt, nowMs) {
    if (!lastHuddleAt) return true;
    const last = Date.parse(lastHuddleAt);
    if (Number.isNaN(last)) return true;
    return nowMs - last >= 55 * 60 * 1000;
  }

  function canStartAutonomousProject(countToday, enabled, paused, haltReason) {
    if (!enabled || paused || haltReason) return false;
    return Number(countToday || 0) < 3;
  }

  function topicTokens(topic) {
    const stop = { the: 1, and: 1, for: 1, with: 1, from: 1, that: 1, this: 1, into: 1 };
    return String(topic || "").toLowerCase().match(/[a-z0-9]+/g)?.filter(function (token) {
      return token.length > 2 && !stop[token];
    }) || [];
  }

  function topicsAreNearRepeat(left, right) {
    const a = topicTokens(left);
    const b = topicTokens(right);
    if (!a.length || !b.length) return false;
    const setB = {};
    b.forEach(function (token) { setB[token] = 1; });
    let shared = 0;
    const seen = {};
    a.forEach(function (token) {
      if (!seen[token] && setB[token]) shared += 1;
      seen[token] = 1;
    });
    const uniqueA = Object.keys(seen).length;
    const uniqueB = Object.keys(setB).length;
    return shared / Math.min(uniqueA, uniqueB) >= 0.6;
  }

  function topicRepeatsAny(topic, previous) {
    return (previous || []).some(function (item) { return topicsAreNearRepeat(topic, item); });
  }

  function projectNeedsWrapUp(stepCount, maxSteps, wrapupDone) {
    return !wrapupDone && Number(stepCount || 0) >= Number(maxSteps || 30);
  }

  return {
    providerOutOfCredit: providerOutOfCredit,
    pickHuddleResponders: pickHuddleResponders,
    huddleIsDue: huddleIsDue,
    canStartAutonomousProject: canStartAutonomousProject,
    topicsAreNearRepeat: topicsAreNearRepeat,
    topicRepeatsAny: topicRepeatsAny,
    projectNeedsWrapUp: projectNeedsWrapUp
  };
});
