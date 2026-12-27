// 두 폰을 맞추는 규칙(순수 함수). 저장소와 주고받는 일은 client.js가 한다.
//
// state.sync = { secret, phone, trips: { <여행 번호>: 기록 } }. 연결하지 않은 폰에는 없다.
// 기록은 같이 보는(보던) 여행에만 있다.
//   { rev, base, from }  저장소와 마지막으로 맞춘 번호, 그때 내용, 그 내용에 든 고침.
//                        지금 여행이 base와 다르면 아직 안 올린 고침이 있다. rev가 null이면 방금 켰다는 뜻이다.
//   { …, sent }          올렸는데 아직 대답을 못 받은 것들([{ rev, trip }]). 앱이 꺼졌다 켜져도 내가 올린 것인지 안다.
//   { …, end: true }     끄거나 모두 지우는 중. 저장소에 없앰 표시(gone)를 올릴 때까지 둔다.
//   { off: true, from }  껐다. 다시 켰을 때 다른 폰이 이어진 여행인 줄 알게 from만 남긴다.
//   { hidden: true }     이 폰에서만 지웠다. 저장소에 있어도 다시 넣지 않는다.
//
// from은 '이 내용에 어느 폰의 몇 번째 고침까지 들었는지'다(폰 → 그 폰의 마지막 번호). 번호(rev)는 '<폰>.<몇 번째>.<아무 글자>'다.
// 저장소의 내용이 내가 아는 것과 어떤 사이인지 이것으로 안다.
//   내가 아는 것이 다 들어 있다: 이어서 고친 것이다. base를 바탕으로 합친다.
//   내가 모르는 것이 없다: 옛것이다(저장소가 비워진 뒤 뒤처져 있던 폰이 먼저 올렸을 때). 그 위에 내 것을 올린다.
//   둘 다 아니다: 갈라진 여행이다. 합치면 거기 없는 것을 '상대가 지웠다'로 잘못 읽으므로, 이 폰의 것을 따로 남긴다.
//
// 저장소를 보고 이 폰의 여행을 지우는 것은, 내가 아는 것을 다 본 상대가 올린 없앰 표시를 봤을 때뿐이다.
// 비었거나 못 읽는 것으로는 지우지 않는다.
import { getTrip, deleteTrip, normalizeTrip } from "../store.js";
import { mergeTrip, sameTrip, sameContent } from "./merge.js";

export const connect = (state, secret, phone) => ({ ...state, sync: { secret, phone, trips: {} } });

export function disconnect(state) {
  const { sync: _sync, ...rest } = state;
  return rest;
}

const SENT_MAX = 3; // 대답을 못 받은 것은 마지막 몇 개만 둔다(폰의 저장 공간은 5MB쯤이고, 하나가 여행 한 벌이다)

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" && v ? v : null);
const readFrom = (raw) => (isObject(raw) ? Object.fromEntries(Object.entries(raw).filter(([, rev]) => text(rev))) : {});

/** 저장된 연결을 읽는다. 연결 자체가 틀리면 null(여행은 살리고 연결만 끊는다), 여행 하나의 기록이 틀리면 그만큼만 버린다 */
export function readSync(raw) {
  if (!isObject(raw) || !/^[A-Za-z0-9_-]{22}$/.test(raw.secret) || !text(raw.phone) || !isObject(raw.trips)) return null;
  const trips = {};
  for (const [id, entry] of Object.entries(raw.trips)) {
    if (!isObject(entry)) continue;
    const sent = (Array.isArray(entry.sent) ? entry.sent : []).filter(isObject)
      .map(({ rev, trip }) => ({ rev: text(rev), trip: normalizeTrip(trip) })).filter(({ rev, trip }) => rev && trip);
    if (entry.hidden) trips[id] = { hidden: true };
    else if (entry.off) trips[id] = { off: true, from: readFrom(entry.from) };
    else {
      trips[id] = {
        rev: text(entry.rev), base: normalizeTrip(entry.base), from: readFrom(entry.from),
        ...(sent.length && { sent }),
        ...(entry.end && { end: true }),
      };
    }
  }
  return { secret: raw.secret, phone: raw.phone, trips };
}

// ---- 번호 ----
/** count는 이 폰이 이 여행을 몇 번째 고친 것인지. 새로 고친 내용이 아니면(없앰 표시, 있던 것을 다시 올리기) 0 */
export const makeRev = (phone, count, tag) => `${phone}.${count}.${tag}`;
const countOf = (rev) => Number(rev?.split(".")[1]) || 0;
/** known에 있는 고침이 from에도 다 들어 있는지 */
const includes = (from, known) => Object.entries(known).every(([phone, rev]) => from[phone] === rev || countOf(from[phone]) > countOf(rev));

const entryOf = (state, id) => state.sync?.trips[id] ?? null;

/** 기록을 바꾼다. entry가 null이면 지운다 */
function withEntry(state, id, entry) {
  const { [id]: _old, ...others } = state.sync.trips;
  return { ...state, sync: { ...state.sync, trips: entry ? { ...others, [id]: entry } : others } };
}

/** 여행을 그 자리에서 바꾸거나, 없으면 끝에 더한다. base와 같은 객체를 나눠 쓰지 않게 늘 새로 베낀다 */
function putTrip(state, trip) {
  const copy = structuredClone(trip);
  const has = state.trips.some((t) => t.id === trip.id);
  return { ...state, trips: has ? state.trips.map((t) => (t.id === trip.id ? copy : t)) : [...state.trips, copy] };
}

export function isShared(state, id) {
  const entry = entryOf(state, id);
  return Boolean(entry && !entry.hidden && !entry.end && !entry.off);
}

export const sharedTrips = (state) => state.trips.filter((t) => isShared(state, t.id));

/** [같이 보기]를 켠다. 끄는 중이었거나 껐던 여행이면 그때 기록을 이어서 쓴다 */
export function share(state, id) {
  if (!state.sync || isShared(state, id)) return state;
  const { base = null, from = {}, sent } = entryOf(state, id) ?? {};
  return withEntry(state, id, { rev: null, base, from, ...(sent && { sent }) });
}

/** 끈 여행의 기록. 남길 from이 없으면 null */
const resting = ({ from }) => (Object.keys(from).length ? { off: true, from } : null);

/** 저장소에 없앰 표시를 올려야 하는 기록. 켜고 나서 한 번도 올린 적이 없으면 올릴 것도 없다(null) */
function ending(entry) {
  if (!entry || entry.hidden || entry.off || (!entry.rev && !entry.base && !entry.sent)) return null;
  return { ...entry, end: true };
}

/** 같이 보기를 끈다: 여행은 이 폰에 남고 다른 폰에서는 없어진다 */
export function unshare(state, id) {
  const entry = entryOf(state, id);
  return isShared(state, id) ? withEntry(state, id, ending(entry) ?? resting(entry)) : state;
}

/** 연결된 폰 모두에서 지운다 */
export const endTrip = (state, id) => unshare(deleteTrip(state, id), id);

/** 이 폰에서만 지운다. 끄는 중이던 여행이면 하던 대로 다른 폰에서도 없앤다 */
export function hideTrip(state, id) {
  const entry = entryOf(state, id);
  const rest = deleteTrip(state, id);
  if (!state.sync || entry?.end) return rest;
  return withEntry(rest, id, ending(entry) || entry?.hidden ? { hidden: true } : null);
}

/** 대답을 못 받은 올리기가 사실은 됐는지 본다: 저장소의 내용에 든 내 마지막 번호가 그것이면, 상대가 그 위에 여러 번 고쳤어도 된 것이다 */
function confirmed(entry, remote, phone) {
  const { sent, ...rest } = entry;
  const landed = sent?.find(({ rev }) => rev === remote?.from?.[phone]);
  return landed ? { ...rest, rev: landed.rev, base: landed.trip, from: { ...entry.from, [phone]: landed.rev } } : entry;
}

/** 저장소에 있던 여행이 처음(또는 갈라진 채로) 들어온다. 같은 번호의 다른 내용이 이 폰에 있으면 따로 남긴다 */
function arrive(state, mine, { rev, trip, from }) {
  const kept = mine && !sameContent(mine, trip)
    ? putTrip(state, { ...mine, id: crypto.randomUUID(), name: `${mine.name} (이 폰에 있던 것)` })
    : state;
  return {
    state: withEntry(putTrip(kept, trip), trip.id, { rev, base: trip, from }),
    push: null, news: { kind: "added", name: trip.name }, redraw: true,
  };
}

/**
 * 여행 하나를 저장소의 기록과 맞춘다.
 * remote: null(없음) | { rev, trip, from } | { rev, gone: true, from }(누가 껐거나 모두 지움) | { rev, unread: true }(이 버전이 열 수 없음)
 * 돌려주는 것: state(할 일이 없으면 받은 그대로), news(사용자에게 알릴 것), redraw(보이는 것이 바뀌었는지),
 * push(올릴 것: { prev }면 이 여행, { prev, gone: true, from }이면 없앰 표시)
 */
export function settle(state, id, remote) {
  const nothing = { state, push: null, news: null, redraw: false };
  const old = entryOf(state, id);
  const mine = getTrip(state, id) ?? null;
  const prev = remote?.rev ?? null;
  if (!state.sync) return nothing;
  if (!old || old.off) {
    if (remote?.trip) return arrive(state, mine, remote);
    return old && !mine ? { ...nothing, state: withEntry(state, id, null) } : nothing;
  }
  if (old.hidden) return remote?.gone ? { ...nothing, state: withEntry(state, id, null) } : nothing;
  const entry = confirmed(old, remote, state.sync.phone);
  const continued = Boolean(remote?.from) && includes(remote.from, entry.from);
  /** 저장소의 내용 위에 내 고침을 얹는다 */
  const merge = (over) => {
    const merged = mergeTrip(entry.base, mine, remote.trip);
    const next = withEntry(putTrip(state, merged), id, { rev: remote.rev, base: remote.trip, from: remote.from, ...over });
    return { state: next, news: null, push: sameTrip(merged, remote.trip) ? null : { prev }, redraw: !sameTrip(merged, mine) };
  };

  if (entry.end) {
    if (remote?.gone) return { ...nothing, state: withEntry(state, id, mine && resting(entry)) };
    // 이 폰에 남기는 여행이면, 그 사이 상대가 고친 것을 먼저 받아 둔다
    if (mine && entry.base && continued && remote.trip && remote.rev !== entry.rev) {
      return { ...merge({ end: true }), push: { prev, gone: true, from: remote.from } };
    }
    // 이 폰이 본 것까지만 봤다고 적는다. 그 사이 상대가 고친 여행은 지워지지 않고 상대 폰에 남는다
    return { ...nothing, push: { prev, gone: true, from: entry.from } };
  }

  if (!mine) {
    // 같이 보는데 이 폰에 내용이 없다(저장이 깨졌을 때 등): 저장소 것을 도로 넣는다
    if (remote?.unread) return nothing;
    if (!remote?.trip) return { ...nothing, state: withEntry(state, id, null) };
    return { ...nothing, state: withEntry(putTrip(state, remote.trip), id, { rev: remote.rev, base: remote.trip, from: remote.from }), redraw: true };
  }
  if (!remote) return { ...nothing, push: { prev } };
  if (remote.unread) return nothing;
  if (remote.gone) {
    // 방금 켰거나, 내가 껐을 때 올린 표시가 다시 켠 뒤에 들어간 것이면 지우지 않고 다시 올린다
    if (entry.rev === null || remote.rev.startsWith(`${state.sync.phone}.`)) return { ...nothing, push: { prev } };
    if (continued && sameTrip(mine, entry.base)) {
      return { ...nothing, state: withEntry(deleteTrip(state, id), id, null), news: { kind: "removed", name: mine.name }, redraw: true };
    }
    return { ...nothing, state: withEntry(state, id, resting(entry)), news: { kind: "kept", name: mine.name }, redraw: true };
  }
  if (remote.rev === entry.rev) {
    return { ...nothing, state: entry === old ? state : withEntry(state, id, entry), push: sameTrip(mine, entry.base) ? null : { prev } };
  }
  if (entry.base && continued) return merge();
  return includes(entry.from, remote.from) ? { ...nothing, push: { prev } } : arrive(state, mine, remote);
}

/** 올리기 직전: 번호를 매기고 무엇을 올리는지 적어 둔다. 돌려주는 것: state, 그리고 올릴 rev·trip·from */
export function sending(state, id, tag) {
  const { phone } = state.sync;
  const entry = entryOf(state, id);
  const trip = getTrip(state, id);
  const { base, from, sent = [] } = entry;
  // 저장소가 비었거나 옛것이라 다시 올릴 뿐, 새로 고친 것은 없다
  if (base && sameTrip(trip, base)) return { state, rev: makeRev(phone, 0, tag), trip, from };
  const again = sent.find((s) => sameTrip(s.trip, trip));
  // 대답을 못 받은 것도 들어갔을 수 있으니, 다른 내용이면 그다음 번호를 쓴다
  const rev = again?.rev ?? makeRev(phone, countOf(sent.at(-1)?.rev ?? from[phone]) + 1, tag);
  const next = again ? state : withEntry(state, id, { ...entry, sent: [...sent, { rev, trip: structuredClone(trip) }].slice(-SENT_MAX) });
  return { state: next, rev, trip, from: { ...from, [phone]: rev } };
}

/** 저장소가 받아들였다고 대답했다. sent는 올린 것({ rev, trip, from } 또는 { rev, gone: true, from }). 그 사이 사용자가 끄거나 켰을 수 있다 */
export function accepted(state, id, { rev, gone, trip, from }) {
  const entry = entryOf(state, id);
  if (!entry || entry.hidden || entry.off) return state;
  if (gone) return entry.end ? withEntry(state, id, getTrip(state, id) ? resting({ from }) : null) : state;
  return withEntry(state, id, { rev, base: structuredClone(trip), from, ...(entry.end && { end: true }) });
}

/**
 * 시트나 여행 설정에서 고친 것을 넣는다. before는 열 때 보던 여행, after는 거기에 고친 것을 더한 여행이다.
 * 열어 둔 사이 다른 폰이 고쳤으면 합치고, 여행이 없어졌으면 이 폰에서만 보는 여행으로 되살린다.
 */
export function overlay(state, before, after) {
  const now = getTrip(state, before.id);
  return putTrip(state, now ? mergeTrip(before, after, now) : after);
}

/** 백업 가져오기: 같이 보는 여행과 연결은 그대로 두고 나머지만 백업 내용으로 바꾼다 */
export function keepShared(state, imported) {
  if (!state.sync) return imported;
  const kept = sharedTrips(state);
  const trips = [...kept, ...imported.trips.filter((t) => !kept.some((k) => k.id === t.id))];
  return { ...imported, trips, sync: state.sync };
}
