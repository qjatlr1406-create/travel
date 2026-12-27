import { test } from "node:test";
import assert from "node:assert/strict";
import {
  todayStr, tripDates, formatDayLabel, formatRange, formatRangeDot, formatDayDot,
  formatShortDay, formatPeriod, nightsLabel, tripCountdown, formatLongDay, formatPillDay, formatMonth, monthCells, nextRange, dayTo, formatWhen,
} from "../js/dates.js";

test("todayStr uses local (Seoul) date, not UTC, early in the morning", () => {
  assert.equal(todayStr(new Date("2026-12-19T16:30:00Z")), "2026-12-20");
});

test("tripDates spans month and year boundaries", () => {
  assert.deepEqual(tripDates("2026-12-30", "2027-01-02"), [
    "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02",
  ]);
});

test("tripDates for a single-day trip", () => {
  assert.deepEqual(tripDates("2026-12-20", "2026-12-20"), ["2026-12-20"]);
});

test("formatDayLabel shows month/day and Korean weekday", () => {
  assert.equal(formatDayLabel("2026-12-20"), "12/20 (일)");
  assert.equal(formatDayLabel("2027-01-02"), "1/2 (토)");
});

test("formatRange omits the year when it is this year", () => {
  assert.equal(formatRange("2026-12-20", "2026-12-23", "2026-12-10"), "12/20 ~ 12/23");
});

test("formatRange shows the year for another year", () => {
  assert.equal(formatRange("2027-02-14", "2027-02-15", "2026-12-10"), "2027/2/14 ~ 2/15");
});

test("formatRange shows the end year when the trip crosses into a new year", () => {
  assert.equal(formatRange("2026-12-30", "2027-01-02", "2026-12-10"), "12/30 ~ 2027/1/2");
});

test("formatRangeDot shows the year once, and again only when it changes", () => {
  assert.equal(formatRangeDot("2026-12-14", "2026-12-16"), "2026.12.14 - 12.16");
  assert.equal(formatRangeDot("2026-12-30", "2027-01-02"), "2026.12.30 - 2027.01.02");
  assert.equal(formatRangeDot("2026-12-14", "2026-12-14"), "2026.12.14");
});

test("formatDayDot is month.day with the weekday", () => {
  assert.equal(formatDayDot("2026-12-14"), "12.14 (월)");
  assert.equal(formatDayDot("2027-01-02"), "01.02 (토)");
});

// ---- 2차 2단계: 새 모양의 날짜 글자와 기간 규칙 ----
const TODAY = "2026-12-11";

test("formatShortDay: '12.14(월)', no leading zeros", () => {
  assert.equal(formatShortDay("2026-12-14"), "12.14(월)");
  assert.equal(formatShortDay("2027-01-09"), "1.9(토)");
});

test("formatPeriod: this year without year, en dash between", () => {
  assert.equal(formatPeriod("2026-12-14", "2026-12-16", TODAY), "12.14(월) – 12.16(수)");
});

test("formatPeriod: start in another year gets the year in front", () => {
  assert.equal(formatPeriod("2027-01-09", "2027-01-10", TODAY), "2027.1.9(토) – 1.10(일)");
});

test("formatPeriod: end year differs from start year, end gets the year", () => {
  assert.equal(formatPeriod("2026-12-30", "2027-01-02", TODAY), "12.30(수) – 2027.1.2(토)");
});

test("formatPeriod: one-day trip shows one date", () => {
  assert.equal(formatPeriod("2026-12-14", "2026-12-14", TODAY), "12.14(월)");
});

test("nightsLabel: nights and days, one day is 당일치기", () => {
  assert.equal(nightsLabel("2026-12-14", "2026-12-16"), "2박 3일");
  assert.equal(nightsLabel("2026-12-14", "2026-12-14"), "당일치기");
  assert.equal(nightsLabel("2026-12-30", "2027-01-02"), "3박 4일");
});

test("tripCountdown: before, first day, last day, after", () => {
  const trip = { start: "2026-12-14", end: "2026-12-16" };
  assert.deepEqual(tripCountdown(trip, "2026-12-11"), { kind: "before", days: 3 });
  assert.deepEqual(tripCountdown(trip, "2026-12-13"), { kind: "before", days: 1 });
  assert.deepEqual(tripCountdown(trip, "2026-12-14"), { kind: "during", dayNo: 1 });
  assert.deepEqual(tripCountdown(trip, "2026-12-16"), { kind: "during", dayNo: 3 });
  assert.deepEqual(tripCountdown(trip, "2026-12-17"), { kind: "after" });
});

test("formatPillDay: Day 알약의 작은 날짜 '12.14 월', 앞자리 0 없이", () => {
  assert.equal(formatPillDay("2026-12-14"), "12.14 월");
  assert.equal(formatPillDay("2027-02-07"), "2.7 일");
});

test("formatLongDay: '12월 11일 (금)'", () => {
  assert.equal(formatLongDay("2026-12-11"), "12월 11일 (금)");
});

test("monthCells: month starting on Sunday has no blanks", () => {
  const cells = monthCells(2026, 11);
  assert.equal(cells.length, 30);
  assert.equal(cells[0], "2026-11-01");
  assert.equal(cells.at(-1), "2026-11-30");
});

test("monthCells: month starting on Saturday has six blanks", () => {
  const cells = monthCells(2026, 8);
  assert.deepEqual(cells.slice(0, 6), [null, null, null, null, null, null]);
  assert.equal(cells[6], "2026-08-01");
  assert.equal(cells.length, 6 + 31);
});

test("monthCells: February, normal and leap year", () => {
  const feb = monthCells(2027, 2);
  assert.equal(feb[0], null);
  assert.equal(feb[1], "2027-02-01");
  assert.equal(feb.filter(Boolean).length, 28);
  assert.equal(feb.at(-1), "2027-02-28");
  assert.equal(monthCells(2028, 2).filter(Boolean).length, 29);
});

test("nextRange: first tap sets the start", () => {
  assert.deepEqual(nextRange({ start: null, end: null }, "2026-12-14"), { start: "2026-12-14", end: null });
});

test("nextRange: later date sets the end", () => {
  assert.deepEqual(nextRange({ start: "2026-12-14", end: null }, "2026-12-16"), { start: "2026-12-14", end: "2026-12-16" });
});

test("nextRange: earlier date moves the start", () => {
  assert.deepEqual(nextRange({ start: "2026-12-14", end: null }, "2026-12-10"), { start: "2026-12-10", end: null });
});

test("nextRange: same date twice is a one-day trip", () => {
  assert.deepEqual(nextRange({ start: "2026-12-14", end: null }, "2026-12-14"), { start: "2026-12-14", end: "2026-12-14" });
});

test("nextRange: tapping after a full range starts over", () => {
  assert.deepEqual(nextRange({ start: "2026-12-14", end: "2026-12-16" }, "2026-12-20"), { start: "2026-12-20", end: null });
});

test("dayTo adds 로 after a vowel or ㄹ and 으로 after other final consonants", () => {
  assert.equal(dayTo(1), "Day 1로"); // 일
  assert.equal(dayTo(2), "Day 2로"); // 이
  assert.equal(dayTo(3), "Day 3으로"); // 삼
  assert.equal(dayTo(6), "Day 6으로"); // 육
  assert.equal(dayTo(7), "Day 7로"); // 칠
  assert.equal(dayTo(10), "Day 10으로"); // 십
  assert.equal(dayTo(11), "Day 11로"); // 십일
  assert.equal(dayTo(13), "Day 13으로"); // 십삼
});

test("formatMonth is the year and the month without a leading zero", () => {
  assert.equal(formatMonth("2026-09-28"), "2026.9");
  assert.equal(formatMonth("2026-12-01"), "2026.12");
});

test("formatWhen says today, yesterday, or the date, in the phone's own time", () => {
  const now = new Date("2026-12-28T00:30:00Z"); // 서울 12월 28일 09:30
  assert.equal(formatWhen(Date.parse("2026-12-28T00:05:00Z"), now), "오늘 09:05");
  assert.equal(formatWhen(Date.parse("2026-12-27T14:59:00Z"), now), "어제 23:59");
  assert.equal(formatWhen(Date.parse("2026-12-26T01:00:00Z"), now), "12월 26일 (토) 10:00");
  assert.equal(formatWhen(Date.parse("2026-12-31T20:00:00Z"), new Date("2027-01-01T03:00:00Z")), "오늘 05:00");
});
