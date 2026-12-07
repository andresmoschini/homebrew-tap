// The selection rules are the part of the gate a contributor meets while iterating. They are worth
// a test because a partial run that silently includes the wrong steps is worse than no run.

import assert from "node:assert/strict";
import test from "node:test";

import { GATE, selectRun, selectSteps } from "../tools/gate.mjs";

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
