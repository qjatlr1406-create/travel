import { test } from "node:test";
import assert from "node:assert/strict";
import { HOLD_MS, MOVE_PX, dropIndex, autoScrollSpeed } from "../js/dragSort.js";

test("a card lifts after 0.4s, and moving more than 8px first means scrolling", () => {
  assert.equal(HOLD_MS, 400);
  assert.equal(MOVE_PX, 8);
});

test("dropIndex counts the other cards whose centre is above the finger", () => {
  assert.equal(dropIndex([100, 200, 300], 50), 0);
  assert.equal(dropIndex([100, 200, 300], 150), 1);
  assert.equal(dropIndex([100, 200, 300], 250), 2);
  assert.equal(dropIndex([100, 200, 300], 350), 3);
});

test("dropIndex with no other cards is 0", () => {
  assert.equal(dropIndex([], 10), 0);
});

test("autoScrollSpeed is 0 away from the edges", () => {
  assert.equal(autoScrollSpeed(300, 0, 600), 0);
  assert.equal(autoScrollSpeed(140, 80, 700), 0);
});

test("autoScrollSpeed scrolls up near the top and down near the bottom, faster closer to the edge", () => {
  assert.ok(autoScrollSpeed(10, 0, 600) < 0);
  assert.ok(autoScrollSpeed(590, 0, 600) > 0);
  assert.ok(autoScrollSpeed(100, 80, 700) < 0);
  assert.ok(autoScrollSpeed(5, 0, 600) < autoScrollSpeed(50, 0, 600));
  assert.ok(autoScrollSpeed(595, 0, 600) > autoScrollSpeed(550, 0, 600));
});

test("autoScrollSpeed is at most 16px a frame, also past the edge", () => {
  assert.equal(autoScrollSpeed(-20, 0, 600), -16);
  assert.equal(autoScrollSpeed(650, 0, 600), 16);
  assert.equal(autoScrollSpeed(0, 0, 600), -16);
});

test("autoScrollSpeed is never 0 inside an edge zone", () => {
  assert.equal(autoScrollSpeed(59.9, 0, 600), -1);
  assert.equal(autoScrollSpeed(540.1, 0, 600), 1);
});
