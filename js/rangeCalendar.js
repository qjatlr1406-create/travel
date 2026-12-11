// 여행 기간 달력: 아래에서 올라오는 판에서 시작 날짜와 끝 날짜를 차례로 누른다.
// 고르는 규칙(끝으로 시작보다 이른 날을 누르면 새 시작)은 dates.js의 nextRange가 맡는다.
import { h, icon, openSheet, closeOnOutsideTap } from "./ui.js";
import { monthCells, nextRange, formatPeriod, nightsLabel } from "./dates.js";

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

/** 달력 위 글자: "12.14(월) – 12.16(수) · 2박 3일" / "12.14(월) – 끝 날짜를 눌러 주세요" / "시작 날짜를 눌러 주세요" */
function rangeLabel({ start, end }, today) {
  if (start && end) return `${formatPeriod(start, end, today)} · ${nightsLabel(start, end)}`;
  if (start) return `${formatPeriod(start, start, today)} – 끝 날짜를 눌러 주세요`;
  return "시작 날짜를 눌러 주세요";
}

/**
 * 기간 판을 열고 고른 기간을 돌려준다.
 * [완료] {start, end}(둘 다 골라야 눌린다), [취소]·Esc·뒤로 가기·바깥 누르기 null(바꾸지 않음)
 */
export function pickRange(current, today) {
  let range = { start: current?.start || null, end: current?.end || null };
  // 처음 보이는 달: 시작일의 달, 없으면 오늘의 달
  const first = range.start ?? today;
  let month = Number(first.slice(0, 4)) * 12 + Number(first.slice(5, 7)) - 1; // 0년 1월부터 센 달 번호

  return new Promise((resolve) => {
    let dialog;
    // 값을 먼저 넘기고 닫는다(닫힘 알림은 조금 늦게 온다)
    const finish = (value) => {
      resolve(value);
      dialog.close();
    };

    const text = h("p", { class: "range-text", "aria-live": "polite" });
    const title = h("h3", { class: "cal-title" });
    const grid = h("div", { class: "cal-grid" });
    const done = h("button", { class: "btn btn-primary", type: "button", onClick: () => finish({ ...range }) }, "완료");
    let days = []; // 이 달의 날짜 칸: { date, weekday, cell, btn }

    /** 고른 기간을 칸에 칠한다. 날짜를 눌러도 칸을 새로 만들지 않으므로 누른 버튼의 포커스가 남는다 */
    function paintRange() {
      const { start, end } = range;
      const spans = Boolean(start && end && start !== end);
      for (const { date, weekday, cell, btn } of days) {
        const isStart = date === start;
        const isEnd = date === end;
        const inRange = spans && date > start && date < end;
        btn.className = ["cal-day", weekday === 0 && "sun", weekday === 6 && "sat", date === today && "today",
          isStart && "is-start", isEnd && "is-end", inRange && "in-range"].filter(Boolean).join(" ");
        btn.setAttribute("aria-pressed", String(isStart || isEnd));
        // 연파랑 띠: 사이 칸은 꽉 채우고, 시작은 오른쪽 반, 끝은 왼쪽 반
        cell.className = ["cal-cell", inRange && "band", spans && isStart && "band-start", spans && isEnd && "band-end"]
          .filter(Boolean).join(" ");
      }
      text.textContent = rangeLabel(range, today);
      done.disabled = !(start && end);
    }

    function showMonth() {
      const y = Math.floor(month / 12);
      const m = (month % 12) + 1;
      title.textContent = `${y}년 ${m}월`;
      days = [];
      grid.replaceChildren(...monthCells(y, m).map((date, i) => {
        if (!date) return h("span", { class: "cal-cell", "aria-hidden": "true" });
        const day = Number(date.slice(8));
        const btn = h("button", {
          type: "button", "data-date": date, "aria-label": `${m}월 ${day}일`,
          onClick: () => {
            range = nextRange(range, date);
            paintRange();
          },
        }, String(day));
        const cell = h("div", { class: "cal-cell" }, btn);
        days.push({ date, weekday: i % 7, cell, btn });
        return cell;
      }));
      paintRange();
    }

    const nav = (label, name, delta) => h("button", {
      class: "cal-nav", type: "button", "aria-label": label,
      onClick: () => {
        month += delta;
        showMonth();
      },
    }, icon(name, 22));

    dialog = openSheet("여행 기간", [
      text,
      h("div", { class: "cal-head" }, nav("이전 달", "chevronLeft", -1), title, nav("다음 달", "chevronRight", 1)),
      h("div", { class: "cal-week", "aria-hidden": "true" },
        WEEK.map((d, i) => h("span", { class: i === 0 ? "sun" : i === 6 ? "sat" : null }, d))),
      grid,
    ], [
      h("button", { class: "btn btn-secondary", type: "button", onClick: () => finish(null) }, "취소"),
      done,
    ], { className: "range-sheet" });
    // Esc·뒤로 가기로 닫히면 바꾸지 않음(이미 값을 넘겼으면 무시된다)
    dialog.addEventListener("close", () => resolve(null));
    closeOnOutsideTap(dialog, () => finish(null));
    showMonth();
  });
}
