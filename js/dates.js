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
