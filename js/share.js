// 하루 일정을 카톡 등에 보낼 글로 만든다(일정 화면의 [보내기]가 폰 공유 창이나 복사로 보낸다)
import { formatLongDay } from "./dates.js";
import { GROUP_LABELS } from "./route.js";

/**
 * 첫 줄 '[여행 이름] Day N · M월 D일 (요일)', 안내 줄마다 '※ ', 빈 줄, 일정마다 '시간 제목 - 장소 (카테고리)'.
 * 시간·장소는 있을 때만 쓰고, 장소는 제목과 다를 때만 쓴다.
 * 메모와 지도 링크는 넣지 않는다(예약번호 같은 개인 정보가 있을 수 있고, 글을 짧게 두려고).
 */
export function dayShareText(trip, date) {
  const day = trip.days[date];
  const n = Object.keys(trip.days).sort().indexOf(date) + 1;
  const notice = (day.notice ?? "").split("\n").map((line) => line.trim()).filter(Boolean).map((line) => `※ ${line}`);
  const items = day.items.map((item) => {
    const place = item.place?.trim();
    const where = place && place !== item.title.trim() ? ` - ${place}` : "";
    const label = GROUP_LABELS[item.category] ?? GROUP_LABELS.etc;
    return `${item.time ? `${item.time} ` : ""}${item.title}${where} (${label})`;
  });
  return [`[${trip.name}] Day ${n} · ${formatLongDay(date)}`, ...notice, ...(items.length ? ["", ...items] : [])].join("\n");
}
