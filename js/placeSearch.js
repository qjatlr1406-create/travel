// 장소 검색 부품(일정 시트와 여행지): 검색 칸, 작은 지도의 번호 핀, 후보 목록. 하나를 고르면 onPick(place).
// 글자를 칠 때마다 찾지 않고 [검색]이나 키보드의 검색 키를 누를 때만 찾는다(구글 요금 아끼기).
import { searchPlaces } from "./maps/google.js";
import { ensureMaps, miniMap } from "./mapPanel.js";
import { GROUP_COLORS } from "./route.js";
import { h } from "./ui.js";

const metaOf = (place) => [place.category, place.area].filter(Boolean).join(" · ");

/** 작은 지도 칸: 지도를 불러올 수 있으면 points를 번호 핀으로 보여 준다(순서가 없으니 점선은 없다) */
export function miniMapBox(points, onTap) {
  const box = h("div", { class: "mini-map-box" });
  ensureMaps().then((ok) => {
    if (!ok || !box.isConnected) {
      if (!ok) box.remove();
      return;
    }
    const { el, handle } = miniMap({ onPinTap: onTap });
    handle.showRoute([], { line: false }); // 다시 쓰는 지도라 앞서 보여 준 핀이 잠깐 남지 않게
    box.append(el);
    // 칸이 화면에 붙고 크기가 정해진 뒤에 맞춘다
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (box.contains(el)) handle.showRoute(points, { line: false });
    }));
  });
  return box;
}

export function placeSearch({
  initialQuery = "", getBias, onPick, label = "장소 검색", labelClass = "field-label", placeholder = "가게·역·관광지 이름",
}) {
  const input = h("input", {
    id: "place-q", type: "search", enterkeyhint: "search", value: initialQuery, autocomplete: "off", placeholder,
  });
  const status = h("p", { class: "search-status", role: "status" });
  const mapSlot = h("div", { class: "mini-map-slot" });
  const list = h("ul", { class: "place-results" });
  const credit = h("p", { class: "place-credit", hidden: true }, "Google 지도");
  let latest = 0; // 늦게 온 앞선 검색 결과는 버린다
  let running = null; // 지금 찾는 글자. 같은 글자로 [검색]·검색 키를 빨리 여러 번 눌러도 한 번만 찾는다(구글 사용량)

  async function run() {
    const query = input.value.trim();
    if (!query) {
      status.textContent = "찾을 장소 이름을 입력해 주세요.";
      return;
    }
    if (query === running) return;
    running = query;
    const mine = ++latest;
    status.textContent = "찾는 중…";
    mapSlot.replaceChildren();
    list.replaceChildren();
    credit.hidden = true;
    let found = null;
    try {
      if (!(await ensureMaps())) throw new Error("maps");
      found = await searchPlaces(query, getBias?.() ?? null);
    } catch {
      found = null;
    } finally {
      if (mine === latest) running = null;
    }
    if (mine !== latest) return;
    if (!found) {
      status.textContent = "검색하지 못했어요. 인터넷 연결을 확인해 주세요.";
      return;
    }
    if (!found.length) {
      status.textContent = "찾는 장소가 없어요. 다른 이름으로 검색해 보세요.";
      return;
    }
    status.textContent = `${found.length}곳을 찾았어요. 하나를 고르세요.`;
    const pick = (place) => place && onPick(place);
    mapSlot.replaceChildren(miniMapBox(
      found.map((p, i) => ({ id: p.placeId, n: i + 1, lat: p.lat, lng: p.lng, group: p.group })),
      (id) => pick(found.find((p) => p.placeId === id)),
    ));
    list.replaceChildren(...found.map((place, i) => h("li", {},
      h("button", { class: "place-result", type: "button", onClick: () => pick(place) },
        h("span", { class: "result-n", style: `background: ${GROUP_COLORS[place.group] ?? GROUP_COLORS.etc}` }, String(i + 1)),
        h("span", { class: "result-text" },
          h("span", { class: "result-name" }, place.name),
          metaOf(place) && h("span", { class: "result-meta" }, metaOf(place)),
          place.address && h("span", { class: "result-address" }, place.address))))));
    credit.hidden = false;
    input.blur(); // 키보드를 내려 후보 목록이 보이게(아이폰은 검색 키를 눌러도 키보드가 남는다)
  }

  // 키보드의 검색 키(Enter): 시트를 저장해 닫지 않고 검색한다. 한글 조합 중의 Enter는 조합을 끝내는 데 쓴다.
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    run();
  });

  if (initialQuery.trim()) queueMicrotask(run);
  return h("div", { class: "place-search" },
    h("label", { class: labelClass, for: "place-q" }, label),
    h("div", { class: "search-row" },
      input,
      h("button", { class: "btn btn-secondary search-btn", type: "button", onClick: run }, "검색")),
    status, mapSlot, list, credit);
}

export { metaOf };
