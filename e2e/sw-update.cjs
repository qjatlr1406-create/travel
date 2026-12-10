// 새 버전을 올렸을 때 폰에 새 파일이 들어가는지 확인한다.
// GitHub Pages처럼 모든 파일을 "Cache-Control: max-age=600"으로 보내는 서버를 띄워서 확인한다.
// 사용: node e2e/sw-update.cjs
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
// 앱 파일은 sw.js의 FILES 목록에서 읽는다(새 파일을 더할 때 여기까지 고치지 않게)
const SW_FILES = [...fs.readFileSync(path.join(ROOT, "sw.js"), "utf8").match(/const FILES = \[([\s\S]*?)\];/)[1]
  .matchAll(/"\.\/([^"]+)"/g)].map((m) => m[1]);
const FILES = ["sw.js", ...SW_FILES];
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".webmanifest": "application/manifest+json", ".png": "image/png",
};

function copyApp(dir) {
  for (const f of FILES) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  }
}

function serve(dir) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(dir, p);
    if (!file.startsWith(dir) || !fs.existsSync(file)) {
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
  return new Promise((resolve) => server.listen(0, () => resolve(server)));
}

function edit(file, from, to) {
  const text = fs.readFileSync(file, "utf8");
  assert.ok(from.test ? from.test(text) : text.includes(from), `${path.basename(file)}에서 바꿀 곳을 못 찾음`);
  fs.writeFileSync(file, text.replace(from, to));
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "travel-sw-"));
  copyApp(dir);
  const server = await serve(dir);
  const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(base);
    await page.locator("h1", { hasText: "내 여행" }).waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));

    // 새 버전 배포: 화면 글자를 바꾸고 CACHE_VERSION을 올린다 (10분 안에)
    edit(path.join(dir, "js/app.js"), 'h("h1", {}, "내 여행")', 'h("h1", {}, "내 여행 v2")');
    edit(path.join(dir, "sw.js"), /CACHE_VERSION = "[^"]+"/, 'CACHE_VERSION = "test-v2"');

    // 폰이 새 버전을 발견하고, 그 버전이 완전히 자리 잡을 때(activated)까지 기다린 뒤 앱을 다시 연다
    const caches = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg.update();
      const sw = reg.installing || reg.waiting || reg.active;
      if (sw.state !== "activated") {
        await new Promise((resolve) => {
          sw.addEventListener("statechange", () => sw.state === "activated" && resolve());
        });
      }
      return self.caches.keys();
    });
    assert.deepEqual(caches, ["travel-test-v2"], "옛 보관함이 남아 있음");
    await page.reload();
    await page.locator("h1").first().waitFor();
    assert.equal(await page.locator("h1").first().innerText(), "내 여행 v2", "새 버전이 폰에 들어가지 않음");
    console.log("PASS 새 버전이 들어감");
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error("FAIL", e.message.split("\n").slice(0, 4).join(" | "));
  process.exit(1);
});
