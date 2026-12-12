import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeTrip, decodeCode, findCode, transferLink, transferMessage, TransferError } from "../js/transfer.js";
import { emptyState, createTrip, addItem, setNotice, addCheck, getTrip } from "../js/store.js";

const BASE = "https://qjatlr1406-create.github.io/travel/";
const fetchedAt = "2026-12-01T10:00:00.000Z";

function sampleTrip() {
  let { state, trip } = createTrip(emptyState(), {
    name: "후쿠오카 여행", start: "2026-12-14", end: "2026-12-16", region: "overseas",
    dest: { provider: "google", placeId: "ChIJdest", name: "후쿠오카시", lat: 33.59, lng: 130.4, fetchedAt, country: "일본" },
  });
  const pin = {
    provider: "google", placeId: "ChIJichiran", name: "이치란 본점", address: "후쿠오카현 후쿠오카시 하카타구 나카스 5-3-2",
    lat: 33.5925, lng: 130.4065, category: "음식점", group: "food", area: "하카타구", fetchedAt,
  };
  state = addItem(state, trip.id, "2026-12-14", { time: "12:00", title: "이치란 라멘 본점", category: "food", memo: "현금만\n줄 길면 패스", pin }).state;
  state = addItem(state, trip.id, "2026-12-14", { title: "자유 시간" }).state;
  state = addItem(state, trip.id, "2026-12-16", { time: "09:30", title: "후쿠오카 공항", category: "transit", memo: "예약번호 777" }).state;
  state = setNotice(state, trip.id, "2026-12-14", "도착하면 호텔에 짐부터 맡기기\n환전한 엔화 챙기기");
  state = addCheck(state, trip.id, "여권", "pack");
  state = addCheck(state, trip.id, "로이스 초콜릿", "buy");
  return getTrip(state, trip.id);
}

// 보낼 때는 일정·체크리스트 번호를 빼고 보낸다(받는 폰이 새로 붙인다). 여행 번호는 보낸다
function withoutIds(trip) {
  const t = structuredClone(trip);
  for (const day of Object.values(t.days)) for (const item of day.items) delete item.id;
  for (const check of t.checklist) delete check.id;
  return t;
}

const kind = (k) => (e) => e instanceof TransferError && e.kind === k;

test("a trip goes into a link message and comes back the same, without item and checklist ids", async () => {
  const trip = sampleTrip();
  const code = await encodeTrip(trip);
  assert.match(code, /^1\.\d+\.[A-Za-z0-9_-]+$/);
  const message = transferMessage(trip, transferLink(BASE, code));
  assert.deepEqual(await decodeCode(findCode(message)), withoutIds(trip));
});

test("the message is three lines: what was sent, how to receive, and the link last", async () => {
  const trip = sampleTrip();
  const code = await encodeTrip(trip);
  const lines = transferMessage(trip, transferLink(BASE, code)).split("\n");
  assert.deepEqual(lines, [
    "[루트온] '후쿠오카 여행' 일정을 보냈어요.",
    "받는 법: 링크를 눌러 안내를 따라 주세요. 링크가 접혀 있으면 [전체보기]를 먼저 눌러요.",
    `${BASE}#/r/${code}`,
  ]);
});

test("format 0 (not packed) comes back too, and packing makes the code shorter", async () => {
  const trip = sampleTrip();
  const plain = await encodeTrip(trip, { compress: false });
  assert.match(plain, /^0\.\d+\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeCode(plain), withoutIds(trip));
  assert.ok((await encodeTrip(trip)).length < plain.length);
});

test("a phone that cannot pack sends format 0", async () => {
  const saved = globalThis.CompressionStream;
  globalThis.CompressionStream = undefined;
  try {
    assert.match(await encodeTrip(sampleTrip()), /^0\./);
  } finally {
    globalThis.CompressionStream = saved;
  }
});

test("findCode finds the code anywhere in pasted text, ignoring line breaks and spaces inside it", async () => {
  const code = await encodeTrip(sampleTrip());
  const link = transferLink(BASE, code);
  assert.equal(findCode(`받은 거예요\n${link}\n`), code);
  assert.equal(findCode(`${link.slice(0, 80)}\n${link.slice(80, 200)} ${link.slice(200)}`), code);
  assert.equal(findCode(`#/r/${code}`), code);
});

test("findCode reads only as many letters as the code says, so text stuck on the end does not matter", async () => {
  const code = await encodeTrip(sampleTrip());
  const link = transferLink(BASE, code);
  assert.equal(findCode(`${link}abc`), code);
  assert.equal(findCode(`${link} 고마워`), code);
});

test("findCode gives null when there is no code", () => {
  assert.equal(findCode("그냥 글이에요"), null);
  assert.equal(findCode(""), null);
  assert.equal(findCode(`${BASE}#/trip/abc`), null);
  assert.equal(findCode(`${BASE}#/r/`), null);
  assert.equal(findCode(undefined), null);
});

test("a code cut short says it was cut", async () => {
  const code = await encodeTrip(sampleTrip());
  await assert.rejects(decodeCode(code.slice(0, -10)), kind("cut"));
  await assert.rejects(decodeCode(findCode(transferLink(BASE, code).slice(0, 500))), kind("cut"));
});

test("a broken code says it is broken", async () => {
  await assert.rejects(decodeCode("1.8.AAAAAAAA"), kind("bad")); // 풀리지 않는 내용
  const notJson = btoa("not json").replace(/=+$/, "");
  await assert.rejects(decodeCode(`0.${notJson.length}.${notJson}`), kind("bad"));
  await assert.rejects(decodeCode("0.4.WzFd"), kind("bad")); // '[1]': 여행 모양이 아니다
  await assert.rejects(decodeCode("1.5.AAAAA"), kind("bad")); // base64로 읽을 수 없는 길이
  await assert.rejects(decodeCode("엉뚱한 글"), kind("bad"));
  await assert.rejects(decodeCode(null), kind("bad"));
});

test("an unknown format number means the sender's app is newer", async () => {
  await assert.rejects(decodeCode("2.5.abcde"), kind("newer"));
});

test("codes that are too long or unpack too big are refused", async () => {
  await assert.rejects(decodeCode(`1.200001.${"A".repeat(10)}`), kind("bad"));
  const huge = sampleTrip();
  huge.days["2026-12-15"].items.push({ id: "x", time: "", title: "큰 메모", category: "etc", memo: " ".repeat(3 * 1024 * 1024), place: "", done: false, pin: null });
  const code = await encodeTrip(huge);
  assert.ok(code.length < 200_000, "아주 잘 줄어든다");
  await assert.rejects(decodeCode(code), kind("bad"));
});

test("a phone that cannot unpack says it is too old for format 1", async () => {
  const code = await encodeTrip(sampleTrip());
  const saved = globalThis.DecompressionStream;
  globalThis.DecompressionStream = undefined;
  try {
    await assert.rejects(decodeCode(code), kind("old"));
  } finally {
    globalThis.DecompressionStream = saved;
  }
});
