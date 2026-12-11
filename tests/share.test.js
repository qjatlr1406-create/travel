import { test } from "node:test";
import assert from "node:assert/strict";
import { dayShareText } from "../js/share.js";

const item = (title, fields = {}) =>
  ({ id: title, time: "", title, category: "etc", memo: "", place: "", done: false, pin: null, ...fields });
const trip = {
  id: "t1", name: "후쿠오카 여행", start: "2026-12-14", end: "2026-12-16", region: "overseas", dest: null,
  days: {
    "2026-12-14": { notice: "도착하면 호텔에 짐부터 맡기기", items: [
      item("이치란 라멘 본점", { time: "12:00", category: "food", place: "이치란 본점" }),
      item("캐널시티 하카타", { time: "14:30", category: "shop", place: "캐널시티 하카타" }),
      item("자유 시간"),
    ] },
    "2026-12-15": { notice: "", items: [item("다자이후", { time: "09:00", category: "sight", done: true })] },
    "2026-12-16": { notice: "  a \n\n b", items: [
      item("공항", { category: "transit", place: "후쿠오카 공항", memo: "https://x.com 예약번호 1234",
        pin: { provider: "google", placeId: "ChIJairport", name: "후쿠오카 공항", lat: 33.59, lng: 130.45 } }),
    ] },
  },
};

test("dayShareText writes the day heading, the notice and one line per item", () => {
  assert.equal(dayShareText(trip, "2026-12-14"), [
    "[후쿠오카 여행] Day 1 · 12월 14일 (월)",
    "※ 도착하면 호텔에 짐부터 맡기기",
    "",
    "12:00 이치란 라멘 본점 - 이치란 본점 (식사)",
    "14:30 캐널시티 하카타 (쇼핑)",
    "자유 시간 (기타)",
  ].join("\n"));
});

test("dayShareText leaves out the notice line when there is none and splits a multi-line notice", () => {
  assert.equal(dayShareText(trip, "2026-12-15"), ["[후쿠오카 여행] Day 2 · 12월 15일 (화)", "", "09:00 다자이후 (관광)"].join("\n"));
  assert.deepEqual(dayShareText(trip, "2026-12-16").split("\n").slice(0, 4),
    ["[후쿠오카 여행] Day 3 · 12월 16일 (수)", "※ a", "※ b", ""]);
});

test("dayShareText never includes memos or map links", () => {
  const text = dayShareText(trip, "2026-12-16");
  assert.equal(text.split("\n").at(-1), "공항 - 후쿠오카 공항 (이동)");
  for (const bit of ["x.com", "1234", "http", "ChIJ", "google"]) assert.ok(!text.includes(bit), `글에 '${bit}'이(가) 들어감`);
});
