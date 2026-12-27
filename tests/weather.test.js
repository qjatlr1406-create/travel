import { test } from "node:test";
import assert from "node:assert/strict";
import { skyOf, chanceOf, forecastUrl, readForecast, cleanWeather, createWeather } from "../js/weather.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const URL_BASE = "https://weather.example/v1/forecast";
const FUKUOKA = { name: "후쿠오카시", lat: 33.5902, lng: 130.4017 };
const NOW = Date.parse("2026-12-28T00:00:00Z"); // 한국 12월 28일 오전 9시
const TODAY = "2026-12-28";
const tripTo = (dest, start = "2026-12-30", end = "2027-01-01") => ({ id: "t", start, end, dest });

/** Open-Meteo가 보내는 모양(공개된 코드 openapi/forecast.yml). 못 구한 값은 null로 온다 */
const answer = (over = {}) => ({
  latitude: 33.6, longitude: 130.4, generationtime_ms: 0.1, utc_offset_seconds: 32400, timezone: "Asia/Tokyo", elevation: 5,
  daily_units: { time: "iso8601", weather_code: "wmo code", temperature_2m_max: "°C", temperature_2m_min: "°C", precipitation_probability_max: "%" },
  daily: {
    time: ["2026-12-28", "2026-12-29", "2026-12-30"], weather_code: [61, 0, 3],
    temperature_2m_max: [12.4, 9.5, 8], temperature_2m_min: [3.6, -0.4, 1.2], precipitation_probability_max: [64, 0, null], ...over,
  },
});
const DAYS = {
  "2026-12-28": { code: 61, min: 4, max: 12, rain: 64 },
  "2026-12-29": { code: 0, min: 0, max: 10, rain: 0 },
  "2026-12-30": { code: 3, min: 1, max: 8, rain: null },
};

test("skyOf names every weather code Open-Meteo can send", () => {
  const names = {
    맑음: [0], "대체로 맑음": [1], "구름 조금": [2], 흐림: [3], 안개: [45, 48], 이슬비: [51, 53, 55, 56, 57],
    비: [61, 63, 65, 66, 67], 눈: [71, 73, 75, 77, 85, 86], 소나기: [80, 81, 82], 뇌우: [95, 96, 99],
  };
  for (const [name, codes] of Object.entries(names)) for (const code of codes) assert.equal(skyOf(code)?.name, name, `${code}`);
  assert.deepEqual([4, 100, null, "0"].map(skyOf), [null, null, null, null]);
});

test("chanceOf tells how likely rain is, and calls it snow only when it is cold", () => {
  const chance = (code, max, rain) => {
    const found = chanceOf({ code, min: -9, max, rain });
    return found && `${found.what} ${found.percent}%`;
  };
  // 맑거나 흐리거나 안개 낀 날: 30%부터
  for (const code of [0, 3, 48]) assert.deepEqual([0, 29, 30, 100].map((rain) => chance(code, 12, rain)), [null, null, "비 30%", "비 100%"]);
  // 비나 눈 그림이 나오는 날은 낮아도 적는다. 그림만 있으면 꼭 올 것처럼 보인다
  for (const code of [51, 61, 80, 95]) assert.equal(chance(code, 12, 19), "비 19%");
  // 받는 확률은 비와 눈을 합친 것이다. 낮이 따뜻하면 눈 예보여도 비가 섞인다
  for (const code of [71, 77, 85]) assert.deepEqual([-2, 3, 4, 11].map((max) => chance(code, max, 19)), ["눈 19%", "눈 19%", "비·눈 19%", "비·눈 19%"]);
  // 확률을 못 받은 날
  for (const code of [0, 61, 71]) assert.equal(chance(code, 1, null), null);
});

test("forecastUrl sends only the rounded place, nothing about the trip", () => {
  const url = new URL(forecastUrl(URL_BASE, FUKUOKA));
  assert.equal(url.origin + url.pathname, URL_BASE);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    latitude: "33.59", longitude: "130.40", timezone: "auto", forecast_days: "16",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
  });
});

test("readForecast turns the answer into days with whole degrees", () => {
  const days = readForecast(answer());
  assert.deepEqual(days, DAYS);
  assert.ok(Object.is(days["2026-12-29"].min, 0), "-0으로 남으면 '-0°'가 될 수 있다");
});

test("readForecast leaves out days without a temperature or a sky, never 0 degrees", () => {
  const holes = (over) => Object.keys(readForecast(answer(over)));
  assert.deepEqual(holes({ temperature_2m_max: [null, 9.5, 8] }), ["2026-12-29", "2026-12-30"]);
  assert.deepEqual(holes({ temperature_2m_min: [3.6, null, 1.2] }), ["2026-12-28", "2026-12-30"]);
  assert.deepEqual(holes({ weather_code: [61, 0, null] }), ["2026-12-28", "2026-12-29"]);
  assert.deepEqual(readForecast(answer({ weather_code: [61, 0, 42] })), { "2026-12-28": DAYS["2026-12-28"], "2026-12-29": DAYS["2026-12-29"] });
  // 비 올 확률이 통째로 없어도 나머지는 보인다
  assert.equal(readForecast(answer({ precipitation_probability_max: undefined }))["2026-12-28"].rain, null);
});

test("readForecast refuses anything that is not a forecast", () => {
  for (const bad of [null, "x", {}, { error: true, reason: "too many" }, { daily: null }, answer({ time: "2026-12-28" }),
    answer({ temperature_2m_max: null }), answer({ weather_code: undefined }), answer({ time: [5, null, "오늘"] })]) {
    assert.equal(readForecast(bad), null, JSON.stringify(bad)?.slice(0, 60));
  }
});

test("cleanWeather keeps only usable forecasts of the last two days, at most eight places", () => {
  const at = NOW - HOUR;
  assert.deepEqual(cleanWeather({ "33.59,130.40": { at, days: DAYS } }, NOW), { "33.59,130.40": { at, days: DAYS } });
  for (const junk of [null, "x", 5, [], { a: null }, { a: { at: "x", days: DAYS } }, { a: { at, days: null } }, { a: { at: NOW - 2 * DAY - 1, days: DAYS } },
    { a: { at: NOW + 2 * DAY + 1, days: DAYS } }, { a: { at, days: { "2026-12-28": { code: 61, min: "4", max: 12, rain: 64 } } } }]) {
    assert.deepEqual(cleanWeather(junk, NOW), {}, JSON.stringify(junk)?.slice(0, 60));
  }
  const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`p${i}`, { at: NOW - i * MINUTE, days: DAYS }]));
  assert.deepEqual(Object.keys(cleanWeather(many, NOW)).sort(), ["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"]);
});

// ---- 언제 받는가 ----
/** 시계와 인터넷을 손으로 움직이는 날씨. replies는 차례로 돌려줄 답(함수면 부른 결과) */
function setup({ saved = {}, replies = [answer()], url = URL_BASE, timeout } = {}) {
  const box = { now: NOW, calls: [], saved: null, changes: 0 };
  const list = [...replies];
  box.weather = createWeather({
    url, saved, timeout,
    now: () => box.now,
    save: (cache) => (box.saved = structuredClone(cache)),
    onChange: () => (box.changes += 1),
    fetch: async (to, options) => {
      box.calls.push(to);
      const reply = list.length > 1 ? list.shift() : list[0];
      const body = typeof reply === "function" ? await reply(options) : reply;
      return body instanceof Response ? body : Response.json(body);
    },
  });
  /** 여행 화면을 봤다. 받는 것이 끝날 때까지 기다린다 */
  box.look = async (trip = tripTo(FUKUOKA), today = TODAY) => {
    box.weather.look(trip, today);
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  return box;
}

test("looking at a trip fetches the forecast once, saves it and tells the screen", async () => {
  const box = setup();
  assert.equal(box.weather.of(FUKUOKA), null);
  box.weather.look(tripTo(FUKUOKA), TODAY);
  box.weather.look(tripTo(FUKUOKA), TODAY); // 받는 중에 화면을 다시 그렸다
  await box.look();
  assert.deepEqual(box.calls, [forecastUrl(URL_BASE, FUKUOKA)]);
  assert.deepEqual(box.weather.of(FUKUOKA), { at: NOW, days: DAYS });
  assert.deepEqual(box.saved, { "33.59,130.40": { at: NOW, days: DAYS } });
  assert.equal(box.changes, 1);
  // 가까운 곳(소수 둘째 자리까지 같다)은 같은 예보를 쓴다
  assert.deepEqual(box.weather.of({ lat: 33.5897, lng: 130.4 }), { at: NOW, days: DAYS });
  assert.equal(box.weather.of({ lat: 35.68, lng: 139.77 }), null);
});

test("a forecast is fetched again after three hours, and stays visible meanwhile", async () => {
  const later = answer({ temperature_2m_max: [20, 20, 20] });
  const box = setup({ replies: [answer(), later] });
  await box.look();
  box.now += 3 * HOUR - 1;
  await box.look();
  assert.equal(box.calls.length, 1);
  box.now += 1;
  box.weather.look(tripTo(FUKUOKA), TODAY);
  assert.equal(box.weather.of(FUKUOKA).days["2026-12-28"].max, 12, "받는 동안 사라졌다");
  await box.look();
  assert.equal(box.calls.length, 2);
  assert.equal(box.weather.of(FUKUOKA).days["2026-12-28"].max, 20);
});

test("a failed fetch is quiet, waits five minutes, and tries at once when the internet is back", async () => {
  const fails = {
    "인터넷 없음": () => Promise.reject(new TypeError("Failed to fetch")),
    "너무 많이 물음": () => new Response("{}", { status: 429 }),
    "고장 난 답": { error: true },
    "글이 아닌 것": () => new Response("<html>", { status: 200 }),
  };
  for (const [name, reply] of Object.entries(fails)) {
    const box = setup({ replies: [reply, answer()] });
    await box.look();
    assert.deepEqual([box.weather.of(FUKUOKA), box.changes, box.saved], [null, 0, null], name);
    box.now += 5 * MINUTE - 1;
    await box.look();
    assert.equal(box.calls.length, 1, `${name}: 5분이 안 됐는데 다시 물었다`);
    box.now += 1;
    await box.look();
    assert.equal(box.calls.length, 2, name);
    assert.deepEqual(box.weather.of(FUKUOKA).days, DAYS, name);
  }
  const box = setup({ replies: [fails["인터넷 없음"], answer()] });
  await box.look();
  box.weather.again();
  await box.look();
  assert.deepEqual(box.weather.of(FUKUOKA)?.days, DAYS);
});

test("a fetch that never answers is given up", async () => {
  let given = null;
  const never = ({ signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject((given = signal.reason ?? "abort")));
  });
  const box = setup({ replies: [never, answer()], timeout: 3 });
  await box.look();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(given, "그만두지 않았다");
  box.weather.again();
  await box.look();
  assert.deepEqual(box.weather.of(FUKUOKA)?.days, DAYS, "그만둔 뒤 다시 받지 못한다");
});

test("a failed fetch keeps the old forecast for two days, then hides it", async () => {
  const box = setup({ saved: { "33.59,130.40": { at: NOW, days: DAYS } }, replies: [() => Promise.reject(new TypeError("x"))] });
  box.now = NOW + 2 * DAY;
  await box.look();
  assert.deepEqual(box.weather.of(FUKUOKA), { at: NOW, days: DAYS });
  box.now += 1;
  assert.equal(box.weather.of(FUKUOKA), null);
});

test("a phone whose clock was turned back asks again", async () => {
  const box = setup();
  await box.look();
  box.now = NOW - 10 * MINUTE;
  await box.look();
  assert.equal(box.calls.length, 2);
  assert.equal(box.weather.of(FUKUOKA).at, box.now);
});

test("nothing is fetched when there is no forecast to show", async () => {
  const box = setup();
  await box.look(tripTo(null));
  await box.look(tripTo(FUKUOKA, "2027-01-14", "2027-01-20")); // 17일 뒤
  await box.look(tripTo(FUKUOKA, "2026-12-20", "2026-12-27")); // 끝난 여행
  assert.deepEqual(box.calls, []);
  await box.look(tripTo(FUKUOKA, "2027-01-13", "2027-01-20")); // 16일 뒤: 날짜가 하루 빠른 곳이면 예보가 있다
  assert.equal(box.calls.length, 1);
  const during = setup();
  await during.look(tripTo(FUKUOKA, "2026-12-20", "2026-12-28"));
  assert.equal(during.calls.length, 1, "여행 마지막 날");
});

test("with an empty address the weather is off", async () => {
  const off = setup({ url: "" });
  await off.look();
  off.weather.again();
  await off.look();
  assert.deepEqual(off.calls, []);
  assert.equal(setup({ url: "", saved: { "33.59,130.40": { at: NOW, days: DAYS } } }).weather.of(FUKUOKA), null, "받아 둔 것도 보이지 않는다");
});

test("only the eight latest places are kept", async () => {
  const box = setup();
  for (let i = 0; i < 10; i += 1) {
    box.now += MINUTE;
    await box.look(tripTo({ lat: 10 + i, lng: 20 }));
  }
  assert.equal(Object.keys(box.saved).length, 8);
  assert.equal(box.weather.of({ lat: 10, lng: 20 }), null);
  assert.ok(box.weather.of({ lat: 19, lng: 20 }));
});
