// 두 폰을 맞추는 규칙(순수 함수). 저장소와 주고받는 일은 client.js가 한다.
//
// state.sync = { secret, phone, trips: { <여행 번호>: 기록 } }. 연결하지 않은 폰에는 없다.
// 기록은 같이 보는(보던) 여행에만 있다.
//   { rev, base }     저장소와 마지막으로 맞춘 번호와 그때 내용. 지금 여행이 base와 다르면 아직 안 올린 고침이 있다.
//                     rev가 null이면 방금 켰다는 뜻이다.
//   { …, sent }       올렸는데 아직 대답을 못 받은 것({ rev, trip }). 앱이 꺼졌다 켜져도 내가 올린 것인지 안다.
//   { …, end: true }  끄거나 모두 지우는 중. 저장소에 없앰 표시(gone)를 올릴 때까지 둔다.
//   { hidden: true }  이 폰에서만 지웠다. 저장소에 있어도 다시 넣지 않는다.
//
// 저장소를 보고 이 폰의 여행을 지우는 것은 상대가 올린 없앰 표시를 봤을 때뿐이다. 비었거나 못 읽는 것으로는 지우지 않는다.
import { getTrip, deleteTrip, normalizeTrip } from "../store.js";
import { mergeTrip, sameTrip, sameContent } from "./merge.js";

export const connect = (state, secret, phone) => ({ ...state, sync: { secret, phone, trips: {} } });

export function disconnect(state) {
  const { sync: _sync, ...rest } = state;
  return rest;
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" && v ? v : null);

/** 저장된 연결을 읽는다. 연결 자체가 틀리면 null(여행은 살리고 연결만 끊는다), 여행 하나의 기록이 틀리면 그만큼만 버린다 */
export function readSync(raw) {
  if (!isObject(raw) || !/^[A-Za-z0-9_-]{22}$/.test(raw.secret) || !text(raw.phone) || !isObject(raw.trips)) return null;
  const trips = {};
  for (const [id, entry] of Object.entries(raw.trips)) {
    if (!isObject(entry)) continue;
    const sent = isObject(entry.sent) && { rev: text(entry.sent.rev), trip: normalizeTrip(entry.sent.trip) };
    trips[id] = entry.hidden ? { hidden: true } : {
      rev: text(entry.rev), base: normalizeTrip(entry.base),
      ...(sent && sent.rev && sent.trip && { sent }),
      ...(entry.end && { end: true }),
    };
  }
  return { secret: raw.secret, phone: raw.phone, trips };
}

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
  return Boolean(entry && !entry.hidden && !entry.end);
}

export const sharedTrips = (state) => state.trips.filter((t) => isShared(state, t.id));

/** [같이 보기]를 켠다. 껐다가 바로 다시 켠 것이면 마지막으로 맞춘 내용(base)을 이어서 쓴다 */
export function share(state, id) {
  if (!state.sync || isShared(state, id)) return state;
  return withEntry(state, id, { rev: null, base: entryOf(state, id)?.base ?? null });
}

/** 저장소에 없앰 표시를 올려야 하는 기록. 한 번도 올린 적이 없으면 올릴 것도 없다(null) */
function ending(entry) {
  if (!entry || entry.hidden || (!entry.rev && !entry.base && !entry.sent)) return null;
  return { ...entry, end: true };
}

/** 같이 보기를 끈다: 여행은 이 폰에 남고 다른 폰에서는 없어진다 */
export const unshare = (state, id) => (isShared(state, id) ? withEntry(state, id, ending(entryOf(state, id))) : state);

/** 연결된 폰 모두에서 지운다 */
export const endTrip = (state, id) => unshare(deleteTrip(state, id), id);

/** 이 폰에서만 지운다 */
export function hideTrip(state, id) {
  const uploaded = ending(entryOf(state, id));
  return state.sync ? withEntry(deleteTrip(state, id), id, uploaded && { hidden: true }) : deleteTrip(state, id);
}

/** 저장소에 있는 것이 내가 올린 것이거나 바로 그 위에 쓴 것이면, 올리기가 된 것이다 */
function confirmed(entry, remote) {
  const { sent, ...rest } = entry;
  if (!sent || !remote || (remote.rev !== sent.rev && remote.prev !== sent.rev)) return entry;
  return { ...rest, rev: sent.rev, base: sent.trip };
}

/** 저장소에 있던 여행이 처음 들어온다. 같은 번호의 다른 내용이 이 폰에 있으면 따로 남긴다 */
function arrive(state, mine, { rev, trip }) {
  const kept = mine && !sameContent(mine, trip)
    ? putTrip(state, { ...mine, id: crypto.randomUUID(), name: `${mine.name} (이 폰에 있던 것)` })
    : state;
  return {
    state: withEntry(putTrip(kept, trip), trip.id, { rev, base: trip }),
    push: null, news: { kind: "added", name: trip.name }, redraw: true,
  };
}

/**
 * 여행 하나를 저장소의 기록과 맞춘다.
 * remote: null(없음) | { rev, prev, trip } | { rev, prev, gone: true } | { rev, prev, unread: true }(이 버전이 열 수 없음)
 * 돌려주는 것: state(할 일이 없으면 받은 그대로), push(올릴 것: { prev, trip } 또는 { prev, gone: true }),
 * news(사용자에게 알릴 것), redraw(보이는 것이 바뀌었는지)
 */
export function settle(state, id, remote) {
  const nothing = { state, push: null, news: null, redraw: false };
  const old = entryOf(state, id);
  const mine = getTrip(state, id) ?? null;
  const prev = remote?.rev ?? null;
  if (!state.sync) return nothing;
  if (!old) return remote?.trip ? arrive(state, mine, remote) : nothing;
  if (old.hidden) return remote?.gone ? { ...nothing, state: withEntry(state, id, null) } : nothing;
  const entry = confirmed(old, remote);

  if (entry.end) {
    if (remote?.gone) return { ...nothing, state: withEntry(state, id, null) };
    const push = { prev, gone: true };
    // 이 폰에 남기는 여행이면, 그 사이 상대가 고친 것을 먼저 합친다
    if (!mine || !entry.base || !remote?.trip || remote.rev === entry.rev) return { ...nothing, push };
    const merged = mergeTrip(entry.base, mine, remote.trip);
    const next = withEntry(putTrip(state, merged), id, { rev: remote.rev, base: remote.trip, end: true });
    return { state: next, push, news: null, redraw: !sameTrip(merged, mine) };
  }

  if (!mine) {
    // 같이 보는데 이 폰에 내용이 없다(저장이 깨졌을 때 등): 저장소 것을 도로 넣는다
    if (!remote?.trip) return remote?.unread ? nothing : { ...nothing, state: withEntry(state, id, null) };
    return { ...nothing, state: withEntry(putTrip(state, remote.trip), id, { rev: remote.rev, base: remote.trip }), redraw: true };
  }
  if (!remote) return { ...nothing, push: { prev, trip: mine } };
  if (remote.unread) return nothing;
  if (remote.gone) {
    // 방금 켰거나, 내가 껐을 때 올린 표시가 다시 켠 뒤에 들어간 것이면 지우지 않고 다시 올린다
    if (entry.rev === null || remote.rev.startsWith(`${state.sync.phone}.`)) return { ...nothing, push: { prev, trip: mine } };
    if (sameTrip(mine, entry.base)) return { ...nothing, state: withEntry(deleteTrip(state, id), id, null), news: { kind: "removed", name: mine.name }, redraw: true };
    return { ...nothing, state: withEntry(state, id, null), news: { kind: "kept", name: mine.name }, redraw: true };
  }
  if (!entry.base) return arrive(state, mine, remote);
  if (remote.rev === entry.rev) {
    const next = entry === old ? state : withEntry(state, id, entry);
    return { ...nothing, state: next, push: sameTrip(mine, entry.base) ? null : { prev, trip: mine } };
  }
  const merged = mergeTrip(entry.base, mine, remote.trip);
  return {
    state: withEntry(putTrip(state, merged), id, { rev: remote.rev, base: remote.trip }),
    push: sameTrip(merged, remote.trip) ? null : { prev, trip: merged },
    news: null, redraw: !sameTrip(merged, mine),
  };
}

/** 올리기 직전: 무엇을 올리는지 적어 둔다. 같은 내용을 다시 올리는 것이면 앞의 번호를 그대로 쓴다 */
export function sending(state, id, rev) {
  const entry = entryOf(state, id);
  const trip = getTrip(state, id);
  if (entry.sent && sameTrip(entry.sent.trip, trip)) return { state, rev: entry.sent.rev, trip };
  return { state: withEntry(state, id, { ...entry, sent: { rev, trip: structuredClone(trip) } }), rev, trip };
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
