// 하루 또는 여행 전체를 카톡 등에 보낼 글로 만든다(일정 화면의 [보내기]가 폰 공유 창이나 복사로 보낸다).
// 메모와 지도 링크는 넣지 않는다(예약번호 같은 개인 정보가 있을 수 있고, 글을 짧게 두려고).
import { formatLongDay, formatPeriod } from "./dates.js";
import { GROUP_LABELS } from "./route.js";

/** 안내 줄마다 '※ '. 줄 앞뒤 빈칸은 떼고 빈 줄은 뺀다 */
const noticeLines = (day) =>
  (day.notice ?? "").split("\n").map((line) => line.trim()).filter(Boolean).map((line) => `※ ${line}`);

/** 일정 한 줄 '시간 제목 - 장소 (카테고리)'. 시간·장소는 있을 때만 쓰고, 장소는 제목과 다를 때만 쓴다 */
function itemLine(item) {
  const place = item.place?.trim();
  const where = place && place !== item.title.trim() ? ` - ${place}` : "";
  const label = GROUP_LABELS[item.category] ?? GROUP_LABELS.etc;
  return `${item.time ? `${item.time} ` : ""}${item.title}${where} (${label})`;
}

/** 여행 안에서 그날이 몇째 날인지(1부터) */
const dayNumber = (trip, date) => Object.keys(trip.days).sort().indexOf(date) + 1;

/** 하루: 첫 줄 '[여행 이름] Day N · M월 D일 (요일)', 안내 줄, 빈 줄, 일정 줄 */
export function dayShareText(trip, date) {
  const day = trip.days[date];
  const items = day.items.map(itemLine);
  return [`[${trip.name}] Day ${dayNumber(trip, date)} · ${formatLongDay(date)}`, ...noticeLines(day),
    ...(items.length ? ["", ...items] : [])].join("\n");
}

/**
 * 여행 전체: 첫 줄 '[여행 이름] 기간'(머리줄과 같은 기간 글자), 그다음 일정이 있는 날마다 빈 줄 하나와
 * 'Day N · M월 D일 (요일)', 안내 줄, 일정 줄. 일정이 없는 날은 안내가 있어도 뺀다.
 */
export function tripShareText(trip, today) {
  const days = Object.keys(trip.days).sort().filter((date) => trip.days[date].items.length > 0);
  const blocks = days.map((date) => [`Day ${dayNumber(trip, date)} · ${formatLongDay(date)}`,
    ...noticeLines(trip.days[date]), ...trip.days[date].items.map(itemLine)].join("\n"));
  return [`[${trip.name}] ${formatPeriod(trip.start, trip.end, today)}`, ...blocks].join("\n\n");
}
