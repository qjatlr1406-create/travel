// 저장소 하나와 폰 여러 대를 한 자리에서 흉내 낸다(시험 도구). 시계도 가짜라 몇 분짜리 일을 금방 돌린다.
// 폰은 진짜 client.js와 storage.js를 쓰고, 인터넷만 가짜다: 늦기, 끊기기, 요청이나 대답만 사라지기.
import { createRequire } from "node:module";
import { createClient } from "../js/sync/client.js";
import { connect } from "../js/sync/state.js";
import { load, save } from "../js/storage.js";
import { emptyState, normalizeTrip } from "../js/store.js";

const { createDb } = createRequire(import.meta.url)("../e2e/fake-db.cjs");

export const ROOM = "0123456789abcdef".repeat(2);
export const SECRET = "abcdefghijklmnopqrstuv";

/** 잠그지 않는 열쇠: 시험이 저장소에 든 내용을 읽을 수 있게. 진짜 잠그기는 sync-seal.test.js가 본다 */
export const plainKeys = {
  room: ROOM,
  seal: async (_id, content) => `1.${JSON.stringify(content)}`,
  open: async (id, body) => {
    if (!body.startsWith("1.")) return null;
    const { trip, from, gone } = JSON.parse(body.slice(2));
    if (gone) return { gone, from };
    const checked = normalizeTrip(trip);
    return checked?.id === id ? { trip: checked, from } : null;
  },
};

export function createWorld() {
  const db = createDb();
  const jobs = [];
  let now = 0, seq = 0;
  const at = (delay, fn) => {
    const job = { time: now + Math.max(0, delay), seq: ++seq, fn };
    jobs.push(job);
    return job;
  };

  /** 가짜 시계를 ms만큼 돌린다 */
  async function run(ms) {
    const end = now + ms;
    for (;;) {
      await new Promise((resolve) => setImmediate(resolve)); // 걸려 있던 약속들을 다 풀고
      let next = -1;
      jobs.forEach((job, i) => {
        if (next < 0 || job.time < jobs[next].time || (job.time === jobs[next].time && job.seq < jobs[next].seq)) next = i;
      });
      if (next < 0 || jobs[next].time > end) break;
      const [job] = jobs.splice(next, 1);
      now = job.time;
      job.fn();
    }
    now = end;
  }

  function createPhone(name, trips = []) {
    const disk = new Map();
    const storage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) };
    // 인터넷: up(연결됨), broken(저장소가 503), lose*(사라짐), delay(한쪽 길에 걸리는 시간)
    // 폰: think(잠그고 여는 데 걸리는 시간), crash가 있으면 앱이 그 오류를 낸다
    // delay가 받는 것: "PUT"·"GET"·"DELETE"(가는 길), "PUT 대답"…(오는 길), "듣기"(연결), "소식"
    const net = { up: true, broken: false, delay: () => 50, loseRequest: () => false, loseReply: () => false, think: () => 0 };
    const phone = {
      name, net, storage, state: connect({ ...emptyState(), trips }, SECRET, name),
      client: null, news: [], statuses: [], redraws: 0, requests: [], sources: new Set(), opens: 0, wire: new Set(),
      errors: [], // 인터넷이 아니라 앱이 틀려서 난 오류. 늘 비어 있어야 한다
    };
    save(storage, phone.state);
    let app = { alive: false };

    /** 앱을 켠다: 폰에 저장된 것을 읽고 저장소에 연결한다 */
    phone.open = () => {
      const me = (app = { alive: true });
      phone.state = load(storage).state;
      const later = (ms, fn) => at(ms, () => me.alive && fn());

      const fetch = (url, { method = "GET", body, signal, keepalive } = {}) => new Promise((resolve, reject) => {
        const { pathname, searchParams } = new URL(url);
        phone.requests.push({ at: now, method, path: pathname, keepalive: Boolean(keepalive), size: body?.length ?? 0 });
        const fail = () => later(5, () => reject(new TypeError("Failed to fetch")));
        signal?.addEventListener("abort", () => later(0, () => reject(new DOMException("timeout", "AbortError"))));
        if (!net.up) return void fail();
        // 떠난 요청은 앱이 꺼지거나 인터넷이 끊겨도 저장소에 닿을 수 있다(phone.wire: 아직 가는 중인 것)
        const land = () => {
          phone.wire.delete(trip);
          if (net.loseRequest()) return fail();
          const path = pathname.replace(/\.json$/, "");
          const bad = db.badPath(path);
          const { ok, value } = net.broken || bad ? {} : method === "GET" ? db.read(path) : { ok: db.write(path, body === undefined ? null : JSON.parse(body)), value: null };
          const status = net.broken ? 503 : bad ? 400 : !ok ? 401 : searchParams.get("print") === "silent" ? 204 : 200;
          return at(net.delay(`${method} 대답`), () => (net.up && !net.loseReply()
            ? later(0, () => resolve({ ok: status < 300, status, json: async () => structuredClone(value) }))
            : fail()));
        };
        const trip = at(net.delay(method), land);
        phone.wire.add(trip);
        return undefined;
      });

      class FakeSource {
        constructor() {
          this.handlers = new Map();
          this.open = true;
          this.last = 0;
          phone.sources.add(this);
          phone.opens += 1;
          later(net.delay("듣기"), () => {
            if (!this.open) return;
            if (!net.up || net.broken) this.emit("error");
            else this.stop = db.listen(ROOM, (change) => this.deliver("put", JSON.stringify(change)));
            this.beat();
          });
        }
        addEventListener(type, fn) { this.handlers.set(type, fn); }
        emit(type, data) { if (this.open) this.handlers.get(type)?.({ data }); }
        /** 저장소가 보낸 순서대로 닿는다 */
        deliver(type, data) {
          this.last = Math.max(this.last, now + net.delay("소식"));
          later(this.last - now, () => this.emit(type, data));
        }
        beat() { later(30_000, () => { if (this.open && this.stop) { this.deliver("keep-alive", "null"); this.beat(); } }); }
        /** 연결이 끊긴다. silent면 브라우저도 모른다(소식만 안 온다) */
        cut(silent) {
          this.stop?.();
          this.stop = null;
          this.last = 0;
          if (!silent) later(20, () => this.emit("error"));
        }
        close() {
          this.open = false;
          this.stop?.();
          phone.sources.delete(this);
        }
      }

      const slowly = (work) => async (...args) => {
        const ms = net.think();
        if (ms) await new Promise((resolve) => later(ms, resolve));
        return work(...args);
      };
      phone.client = createClient({
        url: "https://db.example", phone: name,
        keys: { room: ROOM, seal: slowly(plainKeys.seal), open: slowly(plainKeys.open) },
        getState: () => phone.state,
        apply: (state, redraw) => {
          if (net.crash) throw net.crash;
          phone.state = state;
          save(storage, state);
          if (redraw) phone.redraws += 1;
        },
        onNews: (list) => phone.news.push(...list),
        onStatus: ({ kind }) => phone.statuses.push(kind),
        env: {
          fetch, EventSource: FakeSource, online: () => net.up, complain: (error) => phone.errors.push(error),
          setTimeout: (fn, ms) => later(ms, fn),
          clearTimeout: (job) => { if (job) job.fn = () => {}; },
        },
      });
      phone.client.wake();
      return phone;
    };
    /** 끊긴 연결로 가던 요청은 지금 닿거나 사라진다. 새 연결로 보낸 것보다 늦게 닿는 일은 없다 */
    const flush = () => {
      for (const job of phone.wire) {
        const land = job.fn;
        job.fn = () => {};
        land();
      }
    };
    /** 앱이 갑자기 꺼진다: 대답도 소식도 더 받지 못한다 */
    phone.kill = () => {
      flush();
      app.alive = false;
      for (const source of phone.sources) source.close();
      phone.client = null;
    };
    phone.edit = (change) => {
      phone.state = change(phone.state);
      save(storage, phone.state);
      phone.client?.changed();
    };
    phone.setOnline = (up, { silent = false } = {}) => {
      if (!up) flush();
      net.up = up;
      if (!up) for (const source of phone.sources) source.cut(silent);
      else if (!silent) phone.client?.wake({ again: true });
    };
    return phone;
  }

  return { db, run, at, now: () => now, createPhone };
}
