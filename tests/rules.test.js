// 앱끼리 서로 건드리지 않게 하는 규칙(CLAUDE.md R1~R7) 코드 검사.
// 같은 주소(qjatlr1406-create.github.io) 아래의 다른 앱과 저장소·보관함을 같이 쓰기 때문이다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (file) => readFileSync(join(ROOT, file), "utf8");

const STORAGE_CLEAR = /\b\w*[sS]torage\s*(?:\.\s*clear|\[\s*["']clear["']\s*\])\s*\(/;
const BROWSER_STORAGE = /\b(?:localStorage|sessionStorage|indexedDB)\b/;
const CACHE_WIPE = /\bcaches\s*(?:\.\s*(?:delete|keys)|\[\s*["'](?:delete|keys)["']\s*\])\s*\(/;

/** 앱 코드 파일: sw.js, 그리고 js/ 아래의 모든 .js */
function appCodeFiles() {
  const js = readdirSync(join(ROOT, "js"), { recursive: true })
    .filter((f) => f.endsWith(".js"))
    .map((f) => join("js", f));
  return ["sw.js", ...js];
}

/** sw.js를 Node vm에서 돌려 activate(옛 보관함 정리) 단계만 실행해 본다(app-template과 같은 도구) */
async function runActivate(root, makeKeys) {
  const handlers = {}, deleted = [];
  let keys = [];
  const g = {
    caches: { keys: async () => keys, delete: async (k) => { deleted.push(k); return true; } },
    clients: { claim: async () => {} },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: () => {},
  };
  g.self = g;
  const ctx = vm.createContext(g);
  g.importScripts = (...ps) => ps.forEach((p) => vm.runInContext(readFileSync(join(root, p), "utf8"), ctx));
  vm.runInContext(readFileSync(join(root, "sw.js"), "utf8"), ctx);
  const cache = vm.runInContext("CACHE", ctx);
  keys = makeKeys(cache);
  let done;
  handlers.activate({ waitUntil: (p) => { done = p; } });
  await done;
  return { cache, deleted };
}

const cacheVersion = () => read("sw.js").match(/CACHE_VERSION\s*=\s*"([^"]*)"/)?.[1];

test("the storage-clear check catches clear() on storages but not on maps", () => {
  assert.ok(STORAGE_CLEAR.test("localStorage.clear()"));
  assert.ok(STORAGE_CLEAR.test('sessionStorage["clear"]()'));
  assert.ok(STORAGE_CLEAR.test("storage.clear()"));
  assert.ok(!STORAGE_CLEAR.test("pins.clear()"));
});

test("app code never clears a whole storage (R4)", () => {
  // js/maps/google.js의 pins.clear()는 지도 핀 목록(Map)이라 걸리지 않는다
  const offenders = appCodeFiles().filter((f) => STORAGE_CLEAR.test(read(f)));
  assert.deepEqual(offenders, []);
});

test("only js/storage.js touches browser storage (R3)", () => {
  const offenders = appCodeFiles().filter((f) => f !== join("js", "storage.js") && BROWSER_STORAGE.test(read(f)));
  assert.deepEqual(offenders, []);
});

test("storage keys start with travel-app: (R3)", () => {
  const keys = [...read(join("js", "storage.js")).matchAll(/const \w+_KEY = "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 2, `저장 키를 못 찾음: ${keys.join(", ")}`);
  for (const k of keys) assert.ok(k.startsWith("travel-app:"), `travel-app:로 시작하지 않는 키: ${k}`);
});

test("the cache-wipe check catches caches.delete/keys but not one cache's own entries", () => {
  assert.ok(CACHE_WIPE.test("caches.keys()"));
  assert.ok(CACHE_WIPE.test('self.caches.delete("x")'));
  assert.ok(CACHE_WIPE.test('caches["delete"](k)'));
  assert.ok(!CACHE_WIPE.test("cache.delete(req)"));
});

test("only sw.js deletes or lists caches (R5)", () => {
  // 페이지 코드가 caches.keys()로 훑어 지우면 같은 주소의 다른 앱 보관함까지 지워진다
  const offenders = appCodeFiles().filter((f) => f !== "sw.js" && CACHE_WIPE.test(read(f)));
  assert.deepEqual(offenders, []);
});

test("sw.js deletes only its own older travel-v<number> caches (R5)", async () => {
  const { cache, deleted } = await runActivate(ROOT, (current) => ["travel-v4", current, "travel-diary-v1", "neighbor-v1", "travel-v5x"]);
  assert.equal(cache, `travel-${cacheVersion()}`);
  assert.deepEqual(deleted, ["travel-v4"]);
});

test("CACHE_VERSION looks like v<number> (R5)", () => {
  assert.match(cacheVersion() ?? "", /^v\d+$/);
});

test("the service worker is registered as ./sw.js with no scope option (R6)", () => {
  const calls = appCodeFiles()
    .filter((f) => f.startsWith("js"))
    .flatMap((f) => [...read(f).matchAll(/serviceWorker\.register\(([^)]*)\)/g)].map((m) => m[1].trim()));
  assert.ok(calls.length >= 1, "서비스 워커 등록을 찾지 못함");
  for (const arg of calls) assert.equal(arg, '"./sw.js"');
});

test("the manifest keeps start_url and scope inside the app folder (R1)", () => {
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
});
