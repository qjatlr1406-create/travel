// icons/icon.svg를 홈 화면용 PNG(180, 192, 512px)로 찍어 낸다. 사용: node scripts/make-icons.cjs
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

(async () => {
  const dir = path.join(__dirname, "..", "icons");
  const svg = fs.readFileSync(path.join(dir, "icon.svg"), "utf8");
  const browser = await chromium.launch();
  for (const size of [180, 192, 512]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    await page.screenshot({ path: path.join(dir, `icon-${size}.png`) });
    await page.close();
  }
  await browser.close();
  console.log("icons written");
})();
