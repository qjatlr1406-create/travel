// 저장소(Firebase Realtime Database)와 주고받는 일. SDK 없이 fetch와 EventSource만 쓴다.
// 무엇을 합치고 올릴지는 state.js의 settle이 정하고, 여기서는 저장소 소식을 듣고 여행을 하나씩 차례로 맞춘다.
//
//   rooms/<방>/phones/<폰>: true
//   rooms/<방>/trips/<여행 번호>: { rev, prev, body }   body는 여행이나 없앰 표시를 잠근 글
//
// 저장소는 prev가 지금 rev와 같을 때만 쓰기를 받는다(firebase/database.rules.json).
// 거절되면 먼저 쓴 것을 받아 합친 뒤 다시 올린다. 그래서 다른 폰이 고친 것을 모르고 덮는 일이 없다.
//
// 듣는 동안에는 실시간 소식만 보고 맞춘다. 소식은 저장소에서 일어난 순서대로 오기 때문이다. 올리기의 대답이나 따로 읽은 것은
// 소식보다 빠를 수도 늦을 수도 있어서, 그것으로 앞서 가면 뒤에 온 소식이 옛것인지 새것인지 알 수 없다.
// 그래서 저장소가 바뀐 것을 대답으로 먼저 알았으면, 그 소식이 올 때까지 그 여행을 그대로 둔다.
import { settle, sending, accepted, makeRev } from "./state.js";
import { newTag } from "./seal.js";

const EDIT_DELAY = 300; // 고친 뒤 올리기까지. 연달아 고친 것은 한 번에 올린다
// 이만큼 소식이 없으면 끊긴 것으로 보고 다시 연결한다
const SILENCE = 60_000; // 저장소는 할 말이 없어도 30초마다 신호를 보낸다
const NEWS_WAIT = 10_000; // 저장소가 바뀐 것을 대답으로 먼저 알았을 때: 그 소식이 곧 와야 한다
const TIMEOUT = 15_000; // 요청 하나, 또는 연결한 뒤 첫 소식(방에 있는 것 전부)을 기다리는 시간
const PATIENCE = 120_000; // 첫 소식은 못 받을 때마다 두 배씩, 여기까지 기다려 준다. 로밍처럼 느린 인터넷에서는 다 받는 데 오래 걸린다
const RETRY_FIRST = 1000; // 실패하면 이만큼 뒤에, 그다음부터는 두 배씩 늘려 다시 연결한다
const RETRY_MAX = 60_000;
const KEEPALIVE_MAX = 60_000; // 앱을 나간 뒤에도 브라우저가 끝까지 보내 주는 크기(한도 64KB)

const browser = {
  fetch: (...args) => fetch(...args),
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (id) => clearTimeout(id),
  online: () => navigator.onLine !== false,
  complain: (error) => console.error(error),
  get EventSource() { return EventSource; },
};

/** 저장소에 닿지 못했거나 저장소가 제대로 답하지 않았다: 나중에 다시 하면 된다 */
class Unreachable extends Error {}

/** 요청 하나. 규칙에 걸리거나 저장소가 받을 수 없는 것이면 { refused: true }, 다른 까닭으로 안 되면 Unreachable을 던진다 */
async function send(env, url, { method = "GET", value, keepalive = false } = {}) {
  const gate = new AbortController();
  const timer = env.setTimeout(() => gate.abort(), TIMEOUT);
  try {
    const body = value === undefined ? undefined : JSON.stringify(value);
    const res = await env.fetch(url, {
      method, body, signal: gate.signal, cache: "no-store", keepalive: keepalive && (body?.length ?? 0) < KEEPALIVE_MAX,
    });
    if ([400, 401, 403].includes(res.status)) return { refused: true };
    if (!res.ok) throw new Error(`저장소가 ${res.status}(으)로 답했다`);
    return { value: res.status === 204 ? null : await res.json() };
  } catch (cause) {
    throw new Unreachable(cause.message, { cause });
  } finally {
    env.clearTimeout(timer);
  }
}

/** 그 방에 연결한 폰들(없으면 빈 목록: 아무도 만들지 않은 방이다). 물어보지 못했으면 던진다 */
export async function phonesIn(url, room, fetch = browser.fetch) {
  const { setTimeout, clearTimeout } = browser;
  const { refused, value } = await send({ fetch, setTimeout, clearTimeout }, `${url}/rooms/${room}/phones.json?shallow=true`);
  if (refused) throw new Unreachable("저장소가 거절했다");
  return Object.keys(value ?? {});
}

/**
 * keys: seal.js의 openRoom이 준 것. getState·apply(state, redraw)로 앱의 상태를 읽고 바꾼다(redraw면 다시 그린다).
 * onNews(list)는 새로 보이거나 없어진 여행을, onStatus({ kind, others })는 지금 형편을 알린다.
 *   kind: ok(맞춤) busy(맞추는 중) offline(인터넷 없음) error(저장소가 답하지 않음) update(더 새 버전이 필요함)
 *   others: 연결한 다른 폰이 있는지
 */
export function createClient({ url, keys, phone, getState, apply, onNews, onStatus, env = browser }) {
  let remote = null; // 여행 번호 → 저장소의 기록. 연결하고 아직 못 들었으면 null
  let phones = {};
  let uploading = null; // 지금 올리는 여행. 그 사이 그 여행의 소식이 오면 null이 된다
  const ahead = new Map(); // 여행 번호 → 대답으로 먼저 안 저장소의 기록. 소식이 오면 지운다
  const blocked = new Set(); // 지금 것을 보고 썼는데도 저장소가 받지 않는 여행(너무 클 때 등). 고치거나 소식이 오면 다시 해 본다
  const unread = new Set(); // 이 버전이 열 수 없는 여행
  let source = null;
  let awake = false, stopped = false, pumping = false, again = false;
  let work = Promise.resolve(); // 지금 맞추는 일
  let entering = Promise.resolve(); // 연결하자마자 방에 이 폰을 적는 일(enter)
  let failures = 0;
  let editTimer = null, retryTimer = null, quietTimer = null;
  let told = "";

  /** keepalive: 앱을 나간 뒤에도 브라우저가 끝까지 보낸다 */
  const ask = (method, path, value, keepalive = !awake) => send(env,
    `${url}/rooms/${keys.room}${path}.json${method === "GET" ? "" : "?print=silent"}`, { method, value, keepalive });
  const register = (keepalive) => ask("PUT", `/phones/${phone}`, true, keepalive);

  // ---- 듣기 ----
  /** 방을 듣는다(듣고 있었으면 새로). 처음에 지금 내용이 통째로 오고, 그 뒤로는 바뀐 것만 온다 */
  function listen() {
    forget();
    const mine = (source = new env.EventSource(`${url}/rooms/${keys.room}.json`));
    const on = (type, fn) => mine.addEventListener(type, (e) => source === mine && fn(e));
    on("put", (e) => {
      heard();
      take(JSON.parse(e.data));
    });
    on("keep-alive", heard);
    on("patch", listen); // 우리 앱은 쓰지 않는 소식: 처음부터 다시 듣는다
    for (const type of ["error", "cancel", "auth_revoked"]) on(type, lost);
    expect(Math.min(PATIENCE, TIMEOUT * 2 ** failures));
    report();
  }

  const heard = () => expect(SILENCE);
  /** ms 안에 무슨 소식이든 와야 한다 */
  function expect(ms) {
    env.clearTimeout(quietTimer);
    quietTimer = env.setTimeout(lost, ms);
  }

  function hangUp() {
    source?.close();
    source = null;
    env.clearTimeout(retryTimer);
    env.clearTimeout(quietTimer);
  }

  /** 연결을 끊고 들은 것을 잊는다. 다시 연결하면 지금 내용이 통째로 온다 */
  function forget() {
    hangUp();
    remote = null;
    uploading = null;
    ahead.clear();
    blocked.clear();
  }

  /** 끊겼거나 저장소가 답하지 않는다: 간격을 늘려 가며 다시 연결한다. 올리던 것이 됐는지는 새로 들은 내용으로 안다 */
  function lost() {
    forget();
    if (!awake || stopped) return;
    failures += 1;
    retryTimer = env.setTimeout(listen, env.online() ? Math.min(RETRY_MAX, RETRY_FIRST * 2 ** (failures - 1)) : RETRY_MAX);
    report();
  }

  function take({ path, data }) {
    const [area, id, ...deeper] = path.split("/").filter(Boolean);
    if (area === undefined) {
      phones = data?.phones ?? {};
      remote ??= new Map();
      for (const tripId of new Set([...remote.keys(), ...Object.keys(data?.trips ?? {})])) setRecord(tripId, data?.trips?.[tripId] ?? null);
    } else if (!remote || !id || deeper.length) {
      listen();
      return;
    } else if (area === "phones") {
      const { [id]: _old, ...others } = phones;
      phones = data ? { ...others, [id]: true } : others;
    } else if (area === "trips") {
      setRecord(id, data);
    }
    pump();
  }

  function setRecord(id, record) {
    if (remote.get(id)?.rev === record?.rev) return;
    if (record) remote.set(id, record);
    else remote.delete(id);
    ahead.delete(id);
    blocked.delete(id);
    if (uploading === id) uploading = null;
  }

  // ---- 맞추기 ----
  function pump() {
    if (pumping) again = true;
    else if (remote && !stopped) work = settleAll();
  }

  /** 모든 여행을 하나씩 맞춘다. 도는 사이 새 소식이나 고침이 있으면 한 바퀴 더 돈다 */
  async function settleAll() {
    const news = [];
    pumping = true;
    report();
    try {
      do {
        again = false;
        if (!phones[phone]) await join();
        for (const id of new Set([...Object.keys(getState().sync?.trips ?? {}), ...(remote?.keys() ?? [])])) {
          if (remote && !stopped) await settleOne(id, news);
        }
      } while (again && remote && !stopped);
      if (remote) failures = 0;
    } catch (error) {
      if (!(error instanceof Unreachable)) env.complain(error);
      if (remote) lost(); // 듣던 연결도 같이 끊겨서 이미 다시 연결하는 중이면 한 번만 센다
    }
    pumping = false;
    if (stopped) return;
    if (news.length) onNews(news);
    report();
  }

  /** 방에 이 폰을 적는다 */
  async function join() {
    if ((await register()).refused) throw new Unreachable("방에 들어갈 수 없다");
    phones = { ...phones, [phone]: true };
  }

  async function settleOne(id, news) {
    if (ahead.has(id)) return;
    const record = remote.get(id) ?? null;
    if (record?.body && record.content === undefined) record.content = await keys.open(id, record.body);
    if (stopped || !remote) return;
    if ((remote.get(id) ?? null) !== record) {
      again = true; // 여는 사이 더 새 소식이 왔다
      return;
    }
    const seen = record && { rev: record.rev, ...(record.content ?? { unread: true }) };
    if (seen?.unread && !getState().sync?.trips[id]?.hidden) unread.add(id);
    else unread.delete(id);
    const { state, push, news: heardNews, redraw } = settle(getState(), id, seen);
    change(state, redraw);
    if (heardNews) news.push(heardNews);
    if (push && !blocked.has(id)) await upload(id, push);
  }

  async function upload(id, push) {
    uploading = id;
    again = true;
    // 대답을 받기 전에 앱이 꺼져도 무엇을 올렸는지 알게, 올리기 전에 적어 둔다
    const { state, rev, ...content } = push.gone
      ? { state: getState(), rev: makeRev(phone, 0, newTag()), gone: true, from: push.from }
      : sending(getState(), id, newTag());
    change(state);
    const record = { rev, body: await keys.seal(id, content), ...(push.prev !== null && { prev: push.prev }) };
    if (stopped) return;
    const path = `/trips/${encodeURIComponent(id)}`;
    const { refused } = await ask("PUT", path, record);
    if (stopped) return;
    if (!refused) change(accepted(getState(), id, { rev, ...content }));
    const now = refused && uploading === id ? await ask("GET", path) : { value: record };
    if (uploading !== id) return; // 그 사이 소식이 왔거나 새로 연결했다: 거기서 들은 것과 맞춘다
    uploading = null;
    if (now.refused || (now.value?.rev ?? null) === push.prev) {
      blocked.add(id);
    } else if (source) {
      ahead.set(id, now.value);
      expect(NEWS_WAIT);
    } else {
      setRecord(id, now.value);
    }
  }

  function change(state, redraw = false) {
    if (state !== getState()) apply(state, redraw);
  }

  // ---- 밖에서 부르는 것 ----
  function status() {
    const busy = !remote || pumping || editTimer !== null || ahead.size;
    const kind = !env.online() ? "offline" : unread.size ? "update" : failures > 1 || blocked.size ? "error" : busy ? "busy" : "ok";
    return { kind, others: Object.keys(phones).some((p) => p !== phone) };
  }

  function report() {
    const now = status();
    const key = JSON.stringify(now);
    if (key === told || stopped) return;
    told = key;
    onStatus(now);
  }

  function clearEdit() {
    env.clearTimeout(editTimer);
    editTimer = null;
  }

  function stop() {
    stopped = true;
    hangUp();
    clearEdit();
  }

  return {
    status,
    stop,
    /**
     * 방금 연결했다: 소식을 기다리지 않고 방에 이 폰을 바로 적는다. 연결 링크를 보내느라 곧 카톡으로 넘어가도,
     * 받은 쪽이 연결할 방이 있게 한다. 안 되면 나중에 듣기 시작할 때 다시 적는다(settleAll).
     */
    enter() {
      entering = register(true).catch(() => {});
    },
    /** 화면이 보인다. again이면 듣고 있었어도 새로 연결한다(인터넷이 바뀌었을 때) */
    wake({ again: fresh = false } = {}) {
      if (stopped) return;
      awake = true;
      failures = 0;
      if (!source || fresh) listen();
    },
    /** 화면이 가려진다: 듣기를 그만두고, 남은 고침을 바로 올린다. 이제 소식이 안 오니 저장소의 대답을 보고 맞춘다 */
    sleep() {
      awake = false;
      hangUp();
      clearEdit();
      for (const [id, record] of ahead) setRecord(id, record);
      pump();
    },
    /** 사용자가 고쳤다 */
    changed() {
      if (stopped) return;
      blocked.clear();
      editTimer ??= env.setTimeout(() => {
        editTimer = null;
        pump();
      }, EDIT_DELAY);
      report();
    },
    /** 연결을 끊는다: 저장소에서 이 폰을 빼고, 마지막 폰이면 방을 통째로 지운다. 저장소에 닿지 못하면 던진다 */
    async leave() {
      stop();
      await Promise.all([work, entering]); // 가던 것이 지운 뒤에 닿지 않게
      const { value } = await ask("GET", "/phones");
      const others = Object.keys(value ?? {}).some((p) => p !== phone);
      await ask("DELETE", others ? `/phones/${phone}` : "");
    },
  };
}
