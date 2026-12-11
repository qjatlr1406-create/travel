import { test } from "node:test";
import assert from "node:assert/strict";
import { ROW, wheelValue, wheelScrollTop, stepValue, parseTime, formatTime } from "../js/timeWheel.js";

test("a wheel row is 48px", () => {
  assert.equal(ROW, 48);
});

test("wheelValue: the row in the band, across the three copies", () => {
  assert.equal(wheelValue(0, 24), 0);
  assert.equal(wheelValue(48 * 23, 24), 23);
  assert.equal(wheelValue(48 * 24, 24), 0, "가운데 묶음의 00");
  assert.equal(wheelValue(48 * 71, 24), 23, "마지막 묶음의 23");
});

test("wheelValue: between two rows, the nearer one", () => {
  assert.equal(wheelValue(48 * 14.4, 24), 14);
  assert.equal(wheelValue(48 * 14.6, 24), 15);
  assert.equal(wheelValue(48 * 59.6, 60), 0, "59와 00 사이는 끝이 이어진다");
});

test("wheelScrollTop: the value in the middle copy", () => {
  assert.equal(wheelScrollTop(0, 24), 1152);
  assert.equal(wheelScrollTop(23, 24), 48 * 47);
  assert.equal(wheelValue(wheelScrollTop(30, 60), 60), 30);
});

test("stepValue wraps: 00 before is 23, 59 after is 00", () => {
  assert.equal(stepValue(0, -1, 24), 23);
  assert.equal(stepValue(23, 1, 24), 0);
  assert.equal(stepValue(59, 1, 60), 0);
  assert.equal(stepValue(14, 1, 24), 15);
});

test("parseTime: empty or broken text starts at 00:00", () => {
  assert.deepEqual(parseTime(""), { h: 0, m: 0 });
  assert.deepEqual(parseTime("09:05"), { h: 9, m: 5 });
  assert.deepEqual(parseTime("23:59"), { h: 23, m: 59 });
  assert.deepEqual(parseTime("24:00"), { h: 0, m: 0 });
  assert.deepEqual(parseTime("9:5"), { h: 0, m: 0 });
});

test("formatTime pads to HH:MM", () => {
  assert.equal(formatTime(9, 5), "09:05");
  assert.equal(formatTime(14, 30), "14:30");
});
