// 시험용 저장소. firebase/database.rules.json과 같은 규칙으로 읽기·쓰기·실시간 받기를 흉내 낸다.
// 단위 시험은 createDb()를 바로 쓰고, smoke는 serve()로 띄운 주소를 쓴다.
// 진짜와 같은지는 같은 시험으로 본다: node e2e/fake-db.cjs 9100 을 띄우고 node e2e/real-sync.cjs http://localhost:9100
const http = require("node:http");

const ROOM = /^[0-9a-f]{32}$/;
const isText = (v, max) => typeof v === "string" && v.length <= max;
/** 주소를 칸으로 나눈다. 저장소가 쓸 수 없는 글자가 있으면 null */
function split(path) {
  const text = decodeURIComponent(path);
  return /[.#$[\]]/.test(text) ? null : text.split("/").filter(Boolean);
}

/** 여행 기록 하나의 모양: rev, prev(없어도 됨), 그리고 body와 gone 중 하나 */
function validTrip(id, value) {
  if (id.length > 64 || value === null || typeof value !== "object") return false;
  if (!isText(value.rev, 40) || !(value.prev === undefined || isText(value.prev, 40))) return false;
  if (("body" in value) === ("gone" in value)) return false;
  if ("body" in value ? !isText(value.body, 300_000) : value.gone !== true) return false;
  return Object.keys(value).every((k) => ["rev", "prev", "body", "gone"].includes(k));
}

function createDb() {
  const rooms = new Map(); // 방 → { phones: Map, trips: Map }
  const listeners = new Set();
  const log = []; // 온 쓰기 전부({ path, value, ok }). 무엇이 올라갔는지 본다

  /** 진짜 저장소처럼 빈 칸은 없는 것으로 보인다 */
  function read(path) {
    const [top, room, ...rest] = split(path) ?? [];
    if (top !== "rooms" || !ROOM.test(room ?? "")) return { ok: false, value: null };
    let value = null;
    const found = rooms.get(room);
    if (found) {
      const full = Object.fromEntries(Object.entries(found).filter(([, map]) => map.size).map(([k, map]) => [k, Object.fromEntries(map)]));
      if (Object.keys(full).length) value = structuredClone(full);
    }
    for (const key of rest) value = value?.[key] ?? null;
    return { ok: true, value };
  }

  function store(path, value) {
    const [top, room, area, key, ...deeper] = split(path) ?? [];
    if (top !== "rooms" || !ROOM.test(room ?? "") || deeper.length) return false;
    if (area === undefined) {
      if (value !== null) return false;
      rooms.delete(room);
      return true;
    }
    if (key === undefined || !["phones", "trips"].includes(area)) return false;
    const now = rooms.get(room) ?? { phones: new Map(), trips: new Map() };
    if (area === "phones") {
      if (value !== null && (value !== true || key.length > 40)) return false;
      if (value === null) now.phones.delete(key);
      else now.phones.set(key, true);
    } else {
      if (!validTrip(key, value) || (value.prev ?? null) !== (now.trips.get(key)?.rev ?? null)) return false;
      now.trips.set(key, structuredClone(value));
    }
    rooms.set(room, now);
    return true;
  }

  /** 규칙에 맞으면 쓰고 듣는 쪽에 알린다. 맞지 않으면 false */
  function write(path, value) {
    const ok = store(path, value);
    log.push({ path, value, ok });
    if (ok) {
      const [, room, ...rest] = split(path);
      for (const l of [...listeners]) if (l.room === room) l.fn({ path: `/${rest.join("/")}`, data: value });
    }
    return ok;
  }

  /** 방을 듣는다: 처음에 지금 내용 전체, 그 뒤로 바뀐 것. 그만 듣는 함수를 돌려준다 */
  function listen(room, fn) {
    const l = { room, fn };
    fn({ path: "/", data: read(`rooms/${room}`).value });
    listeners.add(l);
    return () => listeners.delete(l);
  }

  return { read, write, listen, log, badPath: (path) => split(path) === null };
}

/** 저장소를 http로 연다(port가 0이면 빈 자리). down을 true로 하면 모든 요청에 503으로 답한다 */
function serve(db, port = 0) {
  const state = { down: false, requests: 0 };
  const streams = new Set();
  const server = http.createServer((req, res) => {
    const cors = {
      "Access-Control-Allow-Origin": req.headers.origin ?? "*",
      "Access-Control-Allow-Methods": "OPTIONS,GET,POST,PUT,DELETE,PATCH",
    };
    const answer = (status, value) => {
      res.writeHead(status, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-cache" });
      res.end(status === 204 ? undefined : JSON.stringify(value));
    };
    if (req.method === "OPTIONS") return answer(200, null);
    state.requests += 1;
    if (state.down) return answer(503, { error: "down" });
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname.replace(/\.json$/, "");
    const denied = () => answer(401, { error: "Permission denied" });
    if (db.badPath(path)) return answer(400, { error: "Invalid path: Invalid token in path" });
    if (req.method === "GET") {
      const { ok, value } = db.read(path);
      if (!ok) return denied();
      if (!req.headers.accept?.includes("text/event-stream")) return answer(200, value);
      res.writeHead(200, { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      const stop = db.listen(path.split("/").filter(Boolean)[1], (change) => send("put", change));
      const beat = setInterval(() => send("keep-alive", null), 30_000);
      streams.add(res);
      req.on("close", () => {
        clearInterval(beat);
        streams.delete(res);
        stop();
      });
      return undefined;
    }
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      const value = req.method === "DELETE" ? null : JSON.parse(text);
      if (!db.write(path, value)) return denied();
      return url.searchParams.get("print") === "silent" ? answer(204) : answer(200, value);
    });
    return undefined;
  });
  return new Promise((resolve) => {
    server.listen(port, () => resolve({
      url: `http://localhost:${server.address().port}`,
      state,
      /** 저장소가 멈춘 것처럼: 듣던 연결을 끊고 모든 요청을 거절한다 */
      setDown(down) {
        state.down = down;
        if (down) for (const res of streams) res.destroy();
      },
      close: () => {
        for (const res of streams) res.destroy();
        server.close();
      },
    }));
  });
}

module.exports = { createDb, serve };

if (require.main === module) {
  serve(createDb(), Number(process.argv[2] || 9100)).then(({ url }) => console.log(`시험용 저장소: ${url}`));
}
