import { test } from "node:test";
import assert from "node:assert/strict";
import { todayStr, tripDates, formatDayLabel, formatRange } from "../js/dates.js";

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
