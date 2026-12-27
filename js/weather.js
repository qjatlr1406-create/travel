// 날씨 예보(Open-Meteo): 주소 만들기, 답 읽기, 언제 다시 받을지.
// 화면은 weatherView.js, 폰에 두는 일은 storage.js가 맡는다. 문제가 생기면 config.js의 WEATHER_URL을 비운다: 날씨만 사라진다.
import { tripCountdown } from "./dates.js";

const HOUR = 60 * 60 * 1000;
const FRESH_MS = 3 * HOUR; // 이보다 오래된 예보는 새로 받는다
const SHOWN_MS = 48 * HOUR; // 새로 받지 못하면(인터넷 없음) 옛 예보를 여기까지 보인다. 더 오래된 것은 버린다
const RETRY_MS = 5 * 60 * 1000; // 못 받았으면 이만큼 뒤에 다시 해 본다
const TIMEOUT_MS = 15 * 1000;
const FORECAST_DAYS = 16; // 오늘부터 16일. 이보다 먼 예보는 없다
const KEEP_PLACES = 8;

// 하늘 상태(세계기상기구 번호). icon은 ui.js의 그림 이름. 하루의 번호는 그날 가장 궂은 때의 것이다
const SKIES = [
  { name: "맑음", icon: "sky-sun", codes: [0] },
  { name: "대체로 맑음", icon: "sky-sun", codes: [1] },
  { name: "구름 조금", icon: "sky-partly", codes: [2] },
  { name: "흐림", icon: "sky-cloud", codes: [3] },
  { name: "안개", icon: "sky-fog", codes: [45, 48] },
  { name: "이슬비", icon: "sky-rain", codes: [51, 53, 55, 56, 57] },
  { name: "비", icon: "sky-rain", codes: [61, 63, 65, 66, 67] },
  { name: "눈", icon: "sky-snow", snow: true, codes: [71, 73, 75, 77, 85, 86] },
  { name: "소나기", icon: "sky-rain", codes: [80, 81, 82] },
  { name: "뇌우", icon: "sky-storm", codes: [95, 96, 99] },
];
/** 번호의 하늘 상태 { name, icon, snow }. 모르는 번호면 null */
export const skyOf = (code) => SKIES.find((sky) => sky.codes.includes(code)) ?? null;

const RAIN_FROM = 30; // 맑거나 흐린 날은 비 올 확률을 이만큼부터 적는다
const FALLING = 50; // 이 번호부터는 비나 눈이 오는 날씨다. 그림만 있으면 꼭 올 것처럼 보여서 확률이 낮아도 적는다
const SNOWY_MAX = 3; // 받는 확률은 비와 눈을 합친 것이다. 낮이 이보다 따뜻하면 눈 예보여도 비가 섞인다
/** 적어 줄 확률 { what: "비" | "눈" | "비·눈", percent }. 모르거나 적을 만하지 않으면 null */
export function chanceOf({ code, max, rain }) {
  if (rain === null || (code < FALLING && rain < RAIN_FROM)) return null;
  const what = !skyOf(code).snow ? "비" : max <= SNOWY_MAX ? "눈" : "비·눈";
  return { what, percent: rain };
}

/** 예보를 받는 자리. 소수 둘째 자리(약 1km)면 넉넉하다 */
const place = ({ lat, lng }) => [lat.toFixed(2), lng.toFixed(2)];
const keyOf = (dest) => place(dest).join();

/** 보내는 것은 어림한 자리뿐이다. 여행 이름이나 일정은 보내지 않는다 */
export function forecastUrl(base, dest) {
  const [lat, lng] = place(dest);
  return `${base}?latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max`
    + `&timezone=auto&forecast_days=${FORECAST_DAYS}`;
}

const degrees = (n) => Math.round(n) + 0; // -0.4는 -0이 아니라 0

/**
 * 받은 답을 { 날짜: { code, min, max, rain } }로 바꾼다. 예보가 아니면 null.
 * 끝 날짜는 값이 비어(null) 오기도 한다. 기온이나 하늘을 모르는 날은 뺀다(0°로 보이지 않게). 비 올 확률은 몰라도 된다
 */
export function readForecast(json) {
  const {
    time, weather_code: codes, temperature_2m_max: highs, temperature_2m_min: lows, precipitation_probability_max: rains,
  } = json?.daily ?? {};
  if (![time, codes, highs, lows].every(Array.isArray)) return null;
  const days = {};
  time.forEach((date, i) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !skyOf(codes[i]) || !Number.isFinite(highs[i]) || !Number.isFinite(lows[i])) return;
    days[date] = {
      code: codes[i], min: degrees(lows[i]), max: degrees(highs[i]), rain: Number.isFinite(rains?.[i]) ? Math.round(rains[i]) : null,
    };
  });
  return Object.keys(days).length ? days : null;
}

const isDay = (day) => Boolean(day && skyOf(day.code) && Number.isFinite(day.min) && Number.isFinite(day.max)
  && (day.rain === null || Number.isFinite(day.rain)));

/** 폰에 두었던 예보 { 자리: { at, days } }에서 쓸 수 있는 것만: 이틀 안의 것, 최근 여덟 곳 */
export function cleanWeather(saved, now) {
  if (!saved || typeof saved !== "object") return {};
  const usable = Object.entries(saved).filter(([, entry]) => Number.isFinite(entry?.at) && Math.abs(now - entry.at) <= SHOWN_MS
    && entry.days && typeof entry.days === "object" && Object.values(entry.days).every(isDay));
  return Object.fromEntries(usable.sort(([, a], [, b]) => b.at - a.at).slice(0, KEEP_PLACES));
}

/**
 * 예보를 받아 두고 돌려준다. url이 비었으면 아무것도 하지 않는다.
 * save(보관할 것)는 새로 받을 때마다, onChange()는 화면을 다시 그릴 때가 되면 불린다.
 */
export function createWeather({
  url, saved, save, onChange, now = Date.now, fetch = (...args) => globalThis.fetch(...args), timeout = TIMEOUT_MS,
}) {
  let cache = cleanWeather(saved, now());
  const busy = new Set(); // 받는 중인 자리
  const failed = new Map(); // 못 받은 자리 → 그때
  // 폰 시계를 뒤로 돌렸으면(앞날에 받은 것이 되면) 지난 것으로 본다
  const within = (since, ms) => since !== undefined && now() >= since && now() - since < ms;

  async function receive(key, dest) {
    busy.add(key);
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), timeout);
    let days = null;
    try {
      const response = await fetch(forecastUrl(url, dest), { signal: stop.signal });
      days = readForecast(await response.json()); // 너무 많이 물었다는 답(429)처럼 예보가 아니면 null
    } catch {
      // 인터넷이 없거나 답이 이상하다. 날씨는 없어도 되는 것이라 조용히 넘어간다
    }
    clearTimeout(timer);
    busy.delete(key);
    if (!days) {
      failed.set(key, now());
      return;
    }
    failed.delete(key);
    cache = cleanWeather({ ...cache, [key]: { at: now(), days } }, now());
    save(cache);
    onChange();
  }

  return {
    /** 그 여행지의 예보 { at, days }. 없거나 이틀이 지났으면 null */
    of(dest) {
      const entry = url && dest ? cache[keyOf(dest)] : null;
      return entry && Math.abs(now() - entry.at) <= SHOWN_MS ? entry : null;
    },
    /** 이 여행을 보고 있다: 예보가 있을 날짜이고, 가진 것이 없거나 오래됐으면 새로 받는다 */
    look(trip, today) {
      if (!url || !trip.dest) return;
      const left = tripCountdown(trip, today);
      if (left.kind === "after" || left.days > FORECAST_DAYS) return;
      const key = keyOf(trip.dest);
      if (busy.has(key) || within(cache[key]?.at, FRESH_MS) || within(failed.get(key), RETRY_MS)) return;
      receive(key, trip.dest);
    },
    /** 인터넷이 돌아왔다: 못 받은 것을 5분 기다리지 않고 다음에 볼 때 바로 받는다 */
    again: () => failed.clear(),
  };
}
