// 두 폰이 따로 고친 같은 여행을 하나로 합치는 순수 함수들.
// base는 두 폰이 마지막으로 같았던 내용이다. 칸마다 내가 base에서 안 바꿨으면 상대 것, 바꿨으면 내 것을 쓴다.
// 폰 시계는 서로 다를 수 있어서 쓰지 않는다.
import { tripDates } from "../dates.js";
import { WISH, itemLists } from "../items.js";

const isObject = (v) => v !== null && typeof v === "object";

/** 칸 순서와 undefined만 무시하고 똑같은지 */
function equal(a, b) {
  if (a === b) return true;
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => equal(a[k], b[k]));
}

export const sameTrip = equal;

const without = (obj, keys) => Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)));

/** 사람이 보기에 같은 여행인지: 폰마다 다른 일정·체크리스트 번호와, 장소를 다시 받은 흔적은 보지 않는다 */
export function sameContent(a, b) {
  const seen = (item) => ({ ...without(item, ["id", "place", "pin"]), spot: item.pin ? { placeId: item.pin.placeId } : item.place });
  const plain = (trip) => ({
    ...without(trip, ["dest", "checklist", "wishes", "days"]),
    dest: trip.dest?.placeId ?? null,
    checklist: (trip.checklist ?? []).map((c) => without(c, ["id"])),
    wishes: (trip.wishes ?? []).map(seen),
    days: Object.fromEntries(Object.entries(trip.days).map(([date, day]) => [date, { ...day, items: day.items.map(seen) }])),
  });
  return equal(plain(a), plain(b));
}

const pick = (base, mine, theirs) => (equal(mine, base) ? theirs : mine);

/** 칸마다 고른다. 이 버전이 모르는 칸(나중 버전이 더한 것)도 같은 규칙으로 지킨다 */
function mergeFields(base, mine, theirs, skip = []) {
  const out = {};
  for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    if (skip.includes(key)) continue;
    const value = pick(base?.[key], mine[key], theirs[key]);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

// ---- 장소: 글자(place)와 핀(pin)은 한 덩어리. 여행지는 글자 없는 핀으로 본다 ----
const sameSpot = (a, b) => (a.pin && b.pin ? a.pin.placeId === b.pin.placeId : !a.pin && !b.pin && a.place === b.place);

/** 30일마다 좌표를 다시 받는 것은 고침이 아니다: 같은 곳이면 나중에 받은 것을, 다른 곳이면 바꾼 사람 것을 쓴다 */
function pickSpot(base, mine, theirs) {
  if (sameSpot(mine, theirs)) return mine.pin && Date.parse(theirs.pin.fetchedAt) > Date.parse(mine.pin.fetchedAt) ? theirs : mine;
  return base && sameSpot(base, mine) ? theirs : mine;
}

const SPOT = ["place", "pin"];
const spotOf = (item) => item && { place: item.place, pin: item.pin };
const sameItem = (a, b) => sameSpot(a, b) && equal(without(a, SPOT), without(b, SPOT));
const mergeItem = (base, mine, theirs) => ({
  ...mergeFields(base, mine, theirs, SPOT),
  ...pickSpot(spotOf(base), spotOf(mine), spotOf(theirs)),
});

/** 번호로 견줘 남길 것을 모은다. 한쪽이 지운 것은 다른 쪽이 그대로 뒀을 때만 지운다 */
function mergeById(base, mine, theirs, same, merge) {
  const out = new Map();
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const b = base.get(id), m = mine.get(id), t = theirs.get(id);
    if (m && t) out.set(id, merge(b, m, t));
    else if (!b || !same(b, m ?? t)) out.set(id, m ?? t);
  }
  return out;
}

/**
 * 번호 목록의 순서. 내가 순서를 안 바꿨으면 상대 목록을, 바꿨으면 내 목록을 뼈대로 삼고,
 * 거기 없는 것은 다른 쪽 목록에서 바로 앞에 있던 것 뒤에(앞에 아무것도 없으면 맨 앞에) 넣는다.
 */
function mergeOrder(base, mine, theirs, keep) {
  const common = (list, other) => list.filter((id) => other.includes(id));
  const moved = !equal(common(base, mine), common(mine, base));
  const [frame, rest] = moved ? [mine, theirs] : [theirs, mine];
  const out = frame.filter(keep);
  rest.forEach((id, i) => {
    if (!keep(id) || out.includes(id)) return;
    const before = rest.slice(0, i).findLast((other) => out.includes(other));
    out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, id);
  });
  return out;
}

const idsOf = (list) => (list ?? []).map((x) => x.id);
const byId = (list) => new Map((list ?? []).map((x) => [x.id, x]));
/** 일정마다 어느 날에(또는 가고 싶은 곳에) 있는지: 번호 → { date, item, trip } */
const placed = (trip) => new Map(itemLists(trip).flatMap(([date, items]) => items.map((item) => [item.id, { date, item, trip }])));
/** 기간 밖이면 가장 가까운 날. 가고 싶은 곳은 날짜가 아니라서 기간이 바뀌어도 그대로다 */
const clamp = (date, { start, end }) => (date === WISH ? WISH : date < start ? start : date > end ? end : date);

/** 날마다의 일정과 안내, 그리고 가고 싶은 곳 */
function mergeItems(base, mine, theirs, start, end) {
  const nearest = (date) => clamp(date, { start, end });
  const items = mergeById(placed(base), placed(mine), placed(theirs),
    // 기간이 줄어서 저절로 밀려난 것은 옮긴 것으로 치지 않는다
    (b, x) => x.date === clamp(b.date, x.trip) && sameItem(b.item, x.item),
    (b, m, t) => ({ date: pick(b?.date, m.date, t.date), item: mergeItem(b?.item, m.item, t.item) }));

  const listFor = (date, [b, m, t]) => mergeOrder(idsOf(b), idsOf(m), idsOf(t), (id) => items.get(id)?.date === date).map((id) => items.get(id).item);

  const days = {};
  for (const date of tripDates(start, end)) {
    const [b, m, t] = [base, mine, theirs].map((trip) => trip.days[date]);
    const words = m && t ? mergeFields(b ?? { notice: "" }, m, t, ["items"]) : without(m ?? t ?? { notice: "" }, ["items"]);
    days[date] = { ...words, items: listFor(date, [b?.items, m?.items, t?.items]) };
  }
  // 기간 밖으로 밀려난 날: 일정은 가장 가까운 날 끝으로, 고친 안내는 그날 안내 아래에 붙인다
  for (const { date, item } of items.values()) if (nearest(date) !== date) days[nearest(date)].items.push(item);
  for (const date of new Set([...Object.keys(mine.days), ...Object.keys(theirs.days)])) {
    if (nearest(date) === date) continue;
    const old = base.days[date]?.notice ?? "";
    const wrote = [mine, theirs].map((trip) => trip.days[date]?.notice).find((notice) => notice && notice !== old);
    const day = days[nearest(date)];
    if (wrote) day.notice = [day.notice, wrote].filter(Boolean).join("\n");
  }
  return { days, wishes: listFor(WISH, [base.wishes, mine.wishes, theirs.wishes]) };
}

/** 상대 것(theirs) 위에 내가 고친 것(mine)을 얹은 여행. 인자는 바꾸지 않는다 */
export function mergeTrip(base, mine, theirs) {
  if (equal(mine, base)) return structuredClone(theirs);
  if (equal(theirs, base)) return structuredClone(mine);
  const period = (trip) => ({ start: trip.start, end: trip.end });
  const { start, end } = pick(period(base), period(mine), period(theirs));
  const fields = mergeFields(base, mine, theirs, ["start", "end", "dest", "checklist", "wishes", "days"]);
  const checks = mergeById(byId(base.checklist), byId(mine.checklist), byId(theirs.checklist), equal, (b, m, t) => mergeFields(b, m, t));
  const checkOrder = mergeOrder(idsOf(base.checklist), idsOf(mine.checklist), idsOf(theirs.checklist), (id) => checks.has(id));
  const town = (trip) => ({ place: "", pin: trip.dest ?? null });
  return structuredClone({
    ...fields, start, end,
    dest: fields.region === "overseas" ? pickSpot(town(base), town(mine), town(theirs)).pin : null,
    checklist: checkOrder.map((id) => checks.get(id)),
    ...mergeItems(base, mine, theirs, start, end),
  });
}
