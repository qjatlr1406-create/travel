// 시간 바퀴: 아래에서 올라오는 판에서 시(00~23)·분(00~59)을 밀어서 고른다.
// 손가락·마우스 휠은 브라우저의 스크롤 맞춤(scroll-snap)이 맡고, 숫자 목록을 여러 번 이어 붙여 끝이 없어 보이게 한다.
import { h, openSheet, closeOnOutsideTap } from "./ui.js";

/** 한 줄 높이(px). style.css의 .wheel-row와 같다. 보이는 다섯 줄 중 가운데가 고른 값이다 */
export const ROW = 48;

const mod = (n, m) => ((n % m) + m) % m;

/** 가운데 묶음에서 위·아래로 이만큼(px)은 끝에 닿지 않고 구른다. 안드로이드에서 가장 세게 밀면 7000px 남짓 간다 */
const ROOM = 8000;

/** 숫자 목록을 이어 붙이는 묶음 수(홀수, 가운데 묶음 위·아래로 ROOM 이상). 시(24줄)는 15묶음, 분(60줄)은 7묶음 */
export function wheelCopies(count) {
  return 2 * Math.ceil(ROOM / (count * ROW)) + 1;
}

/** 띠에 가장 가까운 줄의 번호. 끝을 넘어 당겨져도(아이폰의 튕김) 띠에 가장 가까운 것은 끝 줄이다 */
function rowIndex(scrollTop, count) {
  return Math.min(Math.max(Math.round(scrollTop / ROW), 0), wheelCopies(count) * count - 1);
}

/** 스크롤 위치에서 가운데 띠에 있는 값(줄 사이면 가까운 줄) */
export function wheelValue(scrollTop, count) {
  return mod(rowIndex(scrollTop, count), count);
}

/** 그 값이 가운데 묶음에서 띠에 오는 스크롤 위치(위·아래 빈 칸 두 줄이 있어서 줄 번호 × 높이) */
export function wheelScrollTop(value, count) {
  return (((wheelCopies(count) - 1) / 2) * count + value) * ROW;
}

/** 하나씩 옮기기. 끝이 이어진다(23 다음은 00) */
export function stepValue(value, delta, count) {
  return mod(value + delta, count);
}

/** "14:30" → {h:14, m:30}. 비었거나 틀리면 00:00에서 시작한다 */
export function parseTime(text) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text ?? "");
  return m ? { h: Number(m[1]), m: Number(m[2]) } : { h: 0, m: 0 };
}

export function formatTime(hour, minute) {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 바퀴 하나. start()는 판이 화면에 붙은 뒤에 불러 처음 값을 띠에 맞춘다 */
function wheel({ count, value, label, unit }) {
  const copies = wheelCopies(count);
  const rows = [];
  for (let copy = 0; copy < copies; copy++) {
    for (let v = 0; v < count; v++) rows.push(h("div", { class: "wheel-row", "aria-hidden": "true" }, String(v).padStart(2, "0")));
  }
  const el = h("div", {
    class: "wheel", role: "spinbutton", tabindex: 0, "aria-label": label, "aria-valuemin": 0, "aria-valuemax": count - 1,
  }, rows);

  let lit = [];
  let touching = false;
  let timer = null;
  const current = () => wheelValue(el.scrollTop, count);

  /** 가운데 줄은 크고 진하게, 멀어질수록 작고 흐리게. 화면 읽기 프로그램에는 지금 값을 알린다 */
  function paint() {
    const k = rowIndex(el.scrollTop, count);
    for (const row of lit) row.className = "wheel-row";
    lit = [];
    for (let d = -3; d <= 3; d++) {
      const row = rows[k + d];
      if (!row) continue;
      row.className = `wheel-row d${Math.abs(d)}`;
      lit.push(row);
    }
    const v = current();
    el.setAttribute("aria-valuenow", v);
    el.setAttribute("aria-valuetext", `${v}${unit}`);
  }

  /** 멈춘 뒤 가운데 묶음의 같은 숫자로 몰래 옮긴다(보이는 것은 같다) */
  function settle() {
    clearTimeout(timer);
    timer = null;
    if (touching) return;
    const k = rowIndex(el.scrollTop, count);
    if (Math.floor(k / count) !== (copies - 1) / 2) el.scrollTop = wheelScrollTop(k % count, count);
    paint();
  }
  const settleLater = () => {
    clearTimeout(timer);
    timer = setTimeout(settle, 150);
  };

  el.addEventListener("scroll", () => {
    paint();
    // 손을 뗀 뒤에도 구르는 동안은 옮기기를 미룬다(구르는 중에 옮기면 안드로이드에서 바퀴가 바로 멈춘다).
    // scrollend가 없는 브라우저는 늘 마지막 스크롤 뒤 150ms에 옮긴다
    if (timer || !("onscrollend" in window)) settleLater();
  }, { passive: true });
  el.addEventListener("scrollend", settle);
  el.addEventListener("touchstart", () => {
    touching = true;
  }, { passive: true });
  const release = () => {
    touching = false;
    settleLater();
  };
  el.addEventListener("touchend", release);
  el.addEventListener("touchcancel", release);

  const jumpTo = (v) => {
    el.scrollTop = wheelScrollTop(v, count);
    paint();
  };
  // 키보드: ↑는 위 숫자(00 → 23), ↓는 아래 숫자
  el.addEventListener("keydown", (e) => {
    const delta = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!delta) return;
    e.preventDefault();
    jumpTo(stepValue(current(), delta, count));
  });
  // 보이는 숫자를 누르면 그 숫자가 가운데로 온다
  el.addEventListener("click", (e) => {
    const i = rows.indexOf(e.target.closest(".wheel-row"));
    if (i >= 0) el.scrollTo({ top: i * ROW, behavior: calm() ? "auto" : "smooth" });
  });

  return { el, value: current, start: () => jumpTo(value) };
}

/**
 * 시간 판을 열고 고른 값을 돌려준다.
 * [완료] "HH:MM", [지우기] ""(시간 없음), [취소]·Esc·뒤로 가기·바깥 누르기 null(바꾸지 않음)
 */
export function pickTime(current) {
  const start = parseTime(current);
  const hour = wheel({ count: 24, value: start.h, label: "시", unit: "시" });
  const minute = wheel({ count: 60, value: start.m, label: "분", unit: "분" });
  return new Promise((resolve) => {
    let dialog;
    // 값을 먼저 넘기고 닫는다. 판은 close()에서 바로 사라지지만 닫힘 알림(close 이벤트)은 조금 늦게 온다
    const finish = (value) => {
      resolve(value);
      dialog.close();
    };
    dialog = openSheet("시간", [
      h("div", { class: "wheels" },
        h("div", { class: "wheel-band", "aria-hidden": "true" }),
        hour.el,
        h("span", { class: "wheel-colon", "aria-hidden": "true" }, ":"),
        minute.el),
    ], [
      h("button", { class: "btn btn-secondary", type: "button", onClick: () => finish(null) }, "취소"),
      // 아직 굴러가는 중이어도 지금 띠에 가장 가까운 숫자를 쓴다(보이는 것과 저장되는 것이 같게)
      h("button", { class: "btn btn-primary", type: "button", onClick: () => finish(formatTime(hour.value(), minute.value())) }, "완료"),
    ], {
      action: h("button", { class: "sheet-action", type: "button", onClick: () => finish("") }, "지우기"),
      className: "time-sheet",
    });
    // Esc·뒤로 가기로 닫히면 바꾸지 않음(이미 값을 넘겼으면 무시된다)
    dialog.addEventListener("close", () => resolve(null));
    closeOnOutsideTap(dialog, () => finish(null));
    hour.start();
    minute.start();
  });
}
