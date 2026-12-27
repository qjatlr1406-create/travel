// 날짜는 "YYYY-MM-DD" 문자열로 다룬다. 계산은 UTC 자정 기준이라 시간대 영향을 받지 않는다.
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n) => String(n).padStart(2, "0");

function parse(date) {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function toStr(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** 폰의 현지 날짜 (toISOString은 UTC라 쓰지 않는다) */
export function todayStr(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** 시작일부터 종료일까지의 날짜 목록 (양 끝 포함) */
export function tripDates(start, end) {
  const dates = [];
  for (let ms = parse(start); ms <= parse(end); ms += DAY_MS) dates.push(toStr(ms));
  return dates;
}

/** "12/20 (일)" */
export function formatDayLabel(date) {
  const d = new Date(parse(date));
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} (${WEEKDAYS[d.getUTCDay()]})`;
}

const md = (date) => {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}`;
};
const year = (date) => date.slice(0, 4);

/** "12/20 ~ 12/23", 다른 해면 "2027/2/14 ~ 2/15" */
export function formatRange(start, end, today) {
  const startText = year(start) === year(today) ? md(start) : `${year(start)}/${md(start)}`;
  const endText = year(end) === year(start) ? md(end) : `${year(end)}/${md(end)}`;
  return `${startText} ~ ${endText}`;
}

const dot = (date) => date.replaceAll("-", ".");

/** "2026.12.14 - 12.16", 해가 바뀌면 "2026.12.30 - 2027.01.02", 하루면 "2026.12.14" */
export function formatRangeDot(start, end) {
  if (start === end) return dot(start);
  return `${dot(start)} - ${year(end) === year(start) ? dot(end.slice(5)) : dot(end)}`;
}

/** "12.14 (월)" */
export function formatDayDot(date) {
  const d = new Date(parse(date));
  return `${dot(date.slice(5))} (${WEEKDAYS[d.getUTCDay()]})`;
}

// ---- 2차 2단계: 새 모양의 날짜 글자 ----
const parts = (date) => date.split("-").map(Number);
const weekday = (date) => WEEKDAYS[new Date(parse(date)).getUTCDay()];
const daysBetween = (from, to) => Math.round((parse(to) - parse(from)) / DAY_MS);

/** "12.14(월)", 앞자리 0 없이 */
export function formatShortDay(date) {
  const [, m, d] = parts(date);
  return `${m}.${d}(${weekday(date)})`;
}

/** "12.14(월) – 12.16(수)". 시작이 올해가 아니면 앞에, 끝 해가 다르면 끝에도 해를 붙인다. 하루면 날짜 하나 */
export function formatPeriod(start, end, today) {
  const startText = year(start) === year(today) ? formatShortDay(start) : `${year(start)}.${formatShortDay(start)}`;
  if (start === end) return startText;
  const endText = year(end) === year(start) ? formatShortDay(end) : `${year(end)}.${formatShortDay(end)}`;
  return `${startText} – ${endText}`;
}

/** "2박 3일", 하루면 "당일치기" */
export function nightsLabel(start, end) {
  const nights = daysBetween(start, end);
  return nights === 0 ? "당일치기" : `${nights}박 ${nights + 1}일`;
}

/** 떠나기 전 {before, days}, 여행 중 {during, dayNo(첫날 1)}, 끝난 뒤 {after} */
export function tripCountdown(trip, today) {
  if (today < trip.start) return { kind: "before", days: daysBetween(today, trip.start) };
  if (today <= trip.end) return { kind: "during", dayNo: daysBetween(trip.start, today) + 1 };
  return { kind: "after" };
}

/** Day 알약의 작은 날짜 "12.14 월", 앞자리 0 없이 */
export function formatPillDay(date) {
  const [, m, d] = parts(date);
  return `${m}.${d} ${weekday(date)}`;
}

/** "12월 11일 (금)" */
export function formatLongDay(date) {
  const [, m, d] = parts(date);
  return `${m}월 ${d}일 (${weekday(date)})`;
}

/** "2026.9": 이름이 같은 여행을 가려 보는 작은 글자 */
export function formatMonth(date) {
  const [y, m] = parts(date);
  return `${y}.${m}`;
}

/** 달력 칸: 일요일부터 시작하도록 앞쪽 빈칸(null)과 그달 날짜들. month는 1~12 */
export function monthCells(y, month) {
  const first = `${y}-${pad(month)}-01`;
  const blanks = new Date(parse(first)).getUTCDay();
  const count = new Date(Date.UTC(y, month, 0)).getUTCDate();
  return [
    ...Array(blanks).fill(null),
    ...Array.from({ length: count }, (_, i) => `${y}-${pad(month)}-${pad(i + 1)}`),
  ];
}

/** 달력에서 날짜를 누를 때마다 바뀌는 기간: 시작 → 끝, 시작보다 앞이면 시작을 바꾸고, 다 고른 뒤 누르면 새 시작 */
export function nextRange({ start, end }, date) {
  if (!start || end || date < start) return { start: date, end: null };
  return { start, end: date };
}

/** 언제였는지: "오늘 09:05", "어제 21:10", "12월 26일 (토) 21:10". 폰의 현지 시각으로 */
export function formatWhen(ms, now = new Date()) {
  const at = new Date(ms);
  const days = daysBetween(todayStr(at), todayStr(now));
  const day = days === 0 ? "오늘" : days === 1 ? "어제" : formatLongDay(todayStr(at));
  return `${day} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** "Day 2로", "Day 3으로": 숫자를 읽은 끝소리에 맞춘 조사(로/으로). 끝자리 3(삼)·6(육)·0(십)이면 받침이 있어 '으로' */
export function dayTo(n) {
  return `Day ${n}${[0, 3, 6].includes(n % 10) ? "으로" : "로"}`;
}
