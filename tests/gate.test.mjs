// The selection rules are the part of the gate a contributor meets while iterating. They are worth
// a test because a partial run that silently includes the wrong steps is worse than no run.

import assert from "node:assert/strict";
import test from "node:test";

import { GATE, selectRun, selectSteps, sessionTrailers } from "../tools/gate.mjs";

test("no names select every step", () => {
  const selected = selectSteps(GATE, []);
  assert.equal(selected.length, GATE.length);
  assert.deepEqual(
    selected.map((step) => step.name),
    GATE.map((step) => step.name),
  );
});

test("names run in gate order whatever the order typed", () => {
  const selected = selectSteps(GATE, ["tests", "manifests"]);
  assert.deepEqual(
    selected.map((step) => step.name),
    ["manifests", "tests"],
  );
});

test("a name typed twice runs once", () => {
  const selected = selectSteps(GATE, ["manifests", "manifests"]);
  assert.deepEqual(
    selected.map((step) => step.name),
    ["manifests"],
  );
});

test("an unknown name is refused with the list of steps", () => {
  assert.throws(
    () => selectSteps(GATE, ["manifest"]),
    (error) => {
      assert.match(error.message, /`manifest` is not a step of the gate/);
      assert.match(error.message, /The steps are: eol, editorconfig/);
      return true;
    },
  );
});

test("the gate names the script it runs and the manifests it reads", () => {
  const names = GATE.map((step) => step.name);
  for (const required of ["manifests", "readme", "idempotent", "tests", "ruby", "shellcheck"]) {
    assert.ok(names.includes(required), `${required} is a step`);
  }
});

test("--online with names adds the online step after them", () => {
  assert.deepEqual(
    selectRun(["manifests"], true).map((step) => step.name),
    ["manifests", "online"],
  );
});

test("--online alone selects every offline step plus online", () => {
  assert.deepEqual(
    selectRun([], true).map((step) => step.name),
    [...GATE.map((step) => step.name), "online"],
  );
});

test("without --online the online step is never selected", () => {
  assert.deepEqual(
    selectRun([], false).map((step) => step.name),
    GATE.map((step) => step.name),
  );
});

test("naming online without the flag is refused", () => {
  assert.throws(() => selectRun(["online"], false), /`online` is not a step of the gate/);
});

// --- The session trailer -----------------------------------------------------

const CLAUDE_ID = "0b6f0d72-3a5f-4c1e-9b3a-6f2d8c1e4a70";
const ANTIGRAVITY_ID = "d41d8cd9-8f00-4c1d-a1b2-3c4d5e6f7a8b";
const OPENCODE_ID = "ses_0a1b2c3d4e5f";

test("no session variable stamps nothing", () => {
  assert.deepEqual(sessionTrailers({}), []);
});

test("each client's id becomes its own key", () => {
  assert.deepEqual(sessionTrailers({ CLAUDE_CODE_SESSION_ID: CLAUDE_ID }), [
    { key: "Claude-Resume", value: CLAUDE_ID },
  ]);
  assert.deepEqual(sessionTrailers({ MONOSPACE_TAP_SESSION_ID: OPENCODE_ID }), [
    { key: "OpenCode-Session", value: OPENCODE_ID },
  ]);
  assert.deepEqual(sessionTrailers({ ANTIGRAVITY_CONVERSATION_ID: ANTIGRAVITY_ID }), [
    { key: "Antigravity-Conversation", value: ANTIGRAVITY_ID },
  ]);
});

test("all three clients together stamp three trailers in a fixed order", () => {
  assert.deepEqual(
    sessionTrailers({
      ANTIGRAVITY_CONVERSATION_ID: ANTIGRAVITY_ID,
      MONOSPACE_TAP_SESSION_ID: OPENCODE_ID,
      CLAUDE_CODE_SESSION_ID: CLAUDE_ID,
    }),
    [
      { key: "Claude-Resume", value: CLAUDE_ID },
      { key: "OpenCode-Session", value: OPENCODE_ID },
      { key: "Antigravity-Conversation", value: ANTIGRAVITY_ID },
    ],
  );
});

test("a malformed id is not stamped", () => {
  assert.deepEqual(sessionTrailers({ CLAUDE_CODE_SESSION_ID: "not-a-uuid" }), []);
  assert.deepEqual(sessionTrailers({ MONOSPACE_TAP_SESSION_ID: "0a1b2c3d4e5f" }), []);
  assert.deepEqual(sessionTrailers({ MONOSPACE_TAP_SESSION_ID: "ses_has spaces" }), []);
  assert.deepEqual(sessionTrailers({ ANTIGRAVITY_CONVERSATION_ID: "" }), []);
});
