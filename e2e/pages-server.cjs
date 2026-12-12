// 브라우저 검사 도구: GitHub Pages처럼 한 주소 아래에 앱 폴더와 '이웃 앱' 폴더를 두고 띄운다.
// app-template 저장소의 e2e/pages-server.cjs와 이름·모양이 같다(그쪽에만 있는 appName은 뺐다).
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml",
};
const NEIGHBOR_PAGE = '<!doctype html><meta charset="utf-8"><title>이웃</title><h1>이웃 앱</h1>';

/** 올릴 앱 파일: sw.js와, sw.js의 FILES 목록(새 파일을 더할 때 여기까지 고치지 않게) */
function appFiles() {
  const list = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8").match(/const FILES = \[([\s\S]*?)\];/);
  assert.ok(list, "sw.js에서 FILES 목록을 못 찾음");
  return ["sw.js", ...[...list[1].matchAll(/"\.\/([^"]+)"/g)].map((m) => m[1])];
}

/** 임시 폴더에 <appFolder>/(앱 파일)과 neighbor/(이웃 앱 화면)를 만든다 */
function makeSite(appFolder) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${appFolder}-site-`));
  const appDir = path.join(dir, appFolder);
  for (const f of appFiles()) {
    fs.mkdirSync(path.dirname(path.join(appDir, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(appDir, f));
  }
  fs.mkdirSync(path.join(dir, "neighbor"));
  fs.writeFileSync(path.join(dir, "neighbor", "index.html"), NEIGHBOR_PAGE);
  return { dir, appDir };
}

/** GitHub Pages처럼 모든 파일을 "Cache-Control: max-age=600"으로 보내는 서버 */
function serve(dir) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(dir, p);
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
      "Cache-Control": "max-age=600",
    });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, () => resolve({ server, base: `http://localhost:${server.address().port}/` })));
}

function edit(file, from, to) {
  const text = fs.readFileSync(file, "utf8");
  assert.ok(from.test ? from.test(text) : text.includes(from), `${path.basename(file)}에서 바꿀 곳을 못 찾음`);
  fs.writeFileSync(file, text.replace(from, to));
}

/** sw.js의 지금 CACHE_VERSION("v<숫자>") */
function cacheVersion(swFile) {
  const m = fs.readFileSync(swFile, "utf8").match(/CACHE_VERSION = "(v\d+)"/);
  assert.ok(m, `${path.basename(swFile)}에서 CACHE_VERSION = "v<숫자>"를 못 찾음`);
  return m[1];
}

/** CACHE_VERSION을 하나 올리고(v<n> → v<n+1>) 새 값을 돌려준다. 지금 숫자에서 올리므로 앱이 버전을 올려도 그대로 돈다. */
function bumpCacheVersion(swFile) {
  const now = cacheVersion(swFile);
  const next = `v${Number(now.slice(1)) + 1}`;
  edit(swFile, `CACHE_VERSION = "${now}"`, `CACHE_VERSION = "${next}"`);
  return next;
}

/** 가장 새 서비스 워커가 완전히 자리 잡을 때(activated)까지 기다린 뒤 보관함 이름들을 돌려준다 */
function waitActivated(page, { update = false } = {}) {
  return page.evaluate(async (doUpdate) => {
    const reg = await navigator.serviceWorker.ready;
    if (doUpdate) await reg.update();
    const sw = reg.installing || reg.waiting || reg.active;
    if (sw.state !== "activated") {
      await new Promise((resolve, reject) => {
        sw.addEventListener("statechange", () => {
          if (sw.state === "activated") resolve();
          if (sw.state === "redundant") reject(new Error("새 서비스 워커를 설치하지 못함"));
        });
      });
    }
    return caches.keys();
  }, update);
}

module.exports = { ROOT, appFiles, makeSite, serve, edit, cacheVersion, bumpCacheVersion, waitActivated };
