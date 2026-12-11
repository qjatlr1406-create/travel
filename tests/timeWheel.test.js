import { test } from "node:test";
import assert from "node:assert/strict";
import { ROW, wheelCopies, wheelValue, wheelScrollTop, stepValue, parseTime, formatTime } from "../js/timeWheel.js";

test("a wheel row is 48px", () => {
  assert.equal(ROW, 48);
});

test("wheelValue: the row in the band, in any copy", () => {
  assert.equal(wheelValue(0, 24), 0);
  assert.equal(wheelValue(48 * 23, 24), 23);
  assert.equal(wheelValue(48 * 24, 24), 0, "두 번째 묶음의 00");
  assert.equal(wheelValue(48 * 71, 24), 23, "세 번째 묶음의 23");
});

test("wheelCopies: an odd number of copies, with room for a hard fling each way", () => {
  for (const count of [24, 60]) {
    const copies = wheelCopies(count);
    assert.equal(copies % 2, 1, `${count}: 가운데 묶음이 있다`);
    // 가운데 묶음의 어느 숫자에서 밀어도 끝에 닿기 전에 위·아래로 8000px(안드로이드에서 가장 세게 민 거리)를 넘게 구른다
    const lastTop = (copies * count - 1) * ROW;
    assert.ok(wheelScrollTop(0, count) >= 8000, `${count}: 위로 ${wheelScrollTop(0, count)}px`);
    assert.ok(lastTop - wheelScrollTop(count - 1, count) >= 8000, `${count}: 아래로 ${lastTop - wheelScrollTop(count - 1, count)}px`);
  }
});

test("wheelValue: pulled past either end (iPhone bounce), the end row", () => {
  assert.equal(wheelValue(-30, 24), 0, "맨 위에서 더 당기면 00");
  assert.equal(wheelValue(-30, 60), 0);
  const lastTop = (wheelCopies(24) * 24 - 1) * ROW;
  assert.equal(wheelValue(lastTop, 24), 23);
  assert.equal(wheelValue(lastTop + 30, 24), 23, "맨 아래에서 더 밀면 23");
});

test("wheelValue: between two rows, the nearer one", () => {
  assert.equal(wheelValue(48 * 14.4, 24), 14);
  assert.equal(wheelValue(48 * 14.6, 24), 15);
  assert.equal(wheelValue(48 * 59.6, 60), 0, "59와 00 사이는 끝이 이어진다");
});

test("wheelScrollTop: the value in the middle copy", () => {
  const middle = (wheelCopies(24) - 1) / 2;
  assert.equal(wheelScrollTop(0, 24), middle * 24 * 48);
  assert.equal(wheelScrollTop(23, 24), (middle * 24 + 23) * 48);
  assert.equal(wheelValue(wheelScrollTop(30, 60), 60), 30);
  assert.equal(wheelScrollTop(30, 60), ((wheelCopies(60) - 1) / 2 * 60 + 30) * 48);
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
