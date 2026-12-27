// 날씨 화면 조각: 날 제목 아래 한 줄(누르면 시트), 여행 날짜 모두의 날씨 시트, 출처. 예보를 받고 읽는 일은 weather.js가 맡는다.
import { h, icon, openSheet, closeOnOutsideTap } from "./ui.js";
import { skyOf } from "./weather.js";
import { formatPillDay, formatWhen } from "./dates.js";

const RAIN_FROM = 30; // 비 올 확률은 이만큼부터 적는다
// 약관: 예보를 보이는 자리 가까이에 링크를 둔다(CC BY 4.0)
const sourceLink = () => h("a", { href: "https://open-meteo.com/", target: "_blank", rel: "noopener" }, "Open-Meteo.com");
const licenceLink = () => h("a", { href: "https://creativecommons.org/licenses/by/4.0/", target: "_blank", rel: "noopener" }, "CC BY 4.0");

const wet = (day) => (skyOf(day.code).snow ? "눈" : "비");
const likely = (day) => day.rain !== null && day.rain >= RAIN_FROM;

function skyIcon(day, size) {
  const { icon: name } = skyOf(day.code);
  return h("span", { class: `sky-icon ${name}` }, icon(name, size));
}
const degrees = (day) => h("span", { class: "sky-degrees" },
  h("span", { class: "sky-low" }, `${day.min}°`), " / ", h("span", { class: "sky-high" }, `${day.max}°`));
const chance = (day) => likely(day) && h("span", { class: "sky-chance" }, `${wet(day)} ${day.rain}%`);
const spoken = (day) =>
  `${skyOf(day.code).name}, 최저 ${day.min}도, 최고 ${day.max}도${likely(day) ? `, ${wet(day)} 올 확률 ${day.rain}%` : ""}`;

/** 날 제목 아래의 한 줄: 그림, 최저/최고, 비 올 확률 */
export const skyButton = (day, onClick) => h("button", {
  class: "sky-btn", type: "button", "aria-label": `날씨: ${spoken(day)}`, onClick,
}, skyIcon(day, 18), degrees(day), chance(day));

/** 일정 목록 끝의 출처 한 줄 */
export const skyCredit = () => h("p", { class: "sky-credit" }, "날씨 예보 ", sourceLink());

/** 여행 날짜 모두의 날씨. forecast는 { at, days } */
export function openSkySheet(trip, forecast, today) {
  const row = (date, i) => {
    const day = date >= today ? forecast.days[date] : null;
    return h("li", { class: "sky-row" },
      h("span", { class: "sky-day" }, h("b", {}, `Day ${i + 1}`), " ", h("span", {}, formatPillDay(date))),
      day
        ? [skyIcon(day, 26), h("span", { class: "sky-name" }, skyOf(day.code).name), h("span", { class: "sky-numbers" }, degrees(day), " ", chance(day))]
        : h("span", { class: "sky-none" }, date < today ? "지난 날" : "아직 예보가 없어요"));
  };
  const close = h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "닫기");
  const dialog = openSheet("날씨", [
    h("p", { class: "sheet-sub" }, trip.dest.name),
    h("ol", { class: "sky-list" }, Object.keys(trip.days).sort().map(row)),
    h("div", { class: "sky-note" },
      h("p", {}, `${formatWhen(forecast.at)}에 받은 예보예요.`),
      h("p", {}, sourceLink(), " · ", licenceLink())),
  ], [close]);
  // 브라우저는 첫 링크(맨 아래 출처)를 골라 거기까지 내려 버린다. 늘 보이는 [닫기]를 고르고 맨 위부터 보인다
  close.focus({ preventScroll: true });
  dialog.scrollTop = 0;
  closeOnOutsideTap(dialog, () => dialog.close());
}
