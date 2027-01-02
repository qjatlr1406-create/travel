// 검색 부품 두 가지. 하나를 고르면 onPick(place).
// 장소(placeSearch, 일정 시트): 작은 지도의 번호 핀과 후보 목록에서 고른다. 여행지(townSearch, 여행 설정): 도시 이름이면 바로 정해진다.
// 글자를 칠 때마다 찾지 않고 [검색]이나 키보드의 검색 키를 누를 때만 찾는다(구글 요금 아끼기).
import { searchPlaces, placeDetails, townNames } from "./maps/google.js";
import { ensureMaps, miniMap } from "./mapPanel.js";
import { GROUP_COLORS } from "./route.js";
import { findTowns } from "./towns.js";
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

/**
 * 검색 칸과 그 아래 결과. find(글자)가 찾은 것을 show가 보여 줄 모양으로 바꾼다.
 * 하나로 분명하면 { pick: 장소 }, 아니면 { text: 안내, map: 작은 지도, rows: 목록의 줄 }(map과 rows는 없어도 된다). guide는 찾기 전의 안내.
 */
function searchField({ initialQuery = "", label, labelClass = "field-label", placeholder, guide, find, show, onPick }) {
  const input = h("input", {
    id: "place-q", type: "search", enterkeyhint: "search", value: initialQuery, autocomplete: "off", placeholder,
  });
  const status = h("p", { class: "search-status", role: "status" }, guide);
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
      found = await find(query);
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
    const { pick, text, map, rows } = show(found);
    if (pick || rows) input.blur(); // 키보드를 내려 찾은 것이 보이게(아이폰은 검색 키를 눌러도 키보드가 남는다)
    if (pick) {
      onPick(pick);
      return;
    }
    status.textContent = text;
    if (!rows) return;
    if (map) mapSlot.replaceChildren(map);
    list.replaceChildren(...rows.map((row) => h("li", {}, row)));
    credit.hidden = false;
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

/** 찾은 곳 한 줄. n이 있으면 작은 지도의 핀과 같은 번호를 붙인다 */
const resultRow = (place, onPick, { n, meta } = {}) =>
  h("button", { class: "place-result", type: "button", onClick: () => onPick(place) },
    n && h("span", { class: "result-n", style: `background: ${GROUP_COLORS[place.group] ?? GROUP_COLORS.etc}` }, String(n)),
    h("span", { class: "result-text" },
      h("span", { class: "result-name" }, place.name),
      meta && h("span", { class: "result-meta" }, meta),
      place.address && h("span", { class: "result-address" }, place.address)));

/** 장소 찾기: 작은 지도의 번호 핀이나 목록에서 고른다 */
export function placeSearch({ initialQuery, getBias, onPick }) {
  return searchField({
    initialQuery, onPick, label: "장소 검색", placeholder: "가게·역·관광지 이름",
    find: (query) => searchPlaces(query, getBias()),
    show: (found) => (found.length ? {
      text: `${found.length}곳을 찾았어요. 하나를 고르세요.`,
      map: miniMapBox(
        found.map((p, i) => ({ id: p.placeId, n: i + 1, lat: p.lat, lng: p.lng, group: p.group })),
        (id) => {
          const place = found.find((p) => p.placeId === id);
          if (place) onPick(place);
        },
      ),
      rows: found.map((place, i) => resultRow(place, onPick, { n: i + 1, meta: metaOf(place) })),
    } : { text: "찾는 장소가 없어요. 다른 이름으로 검색해 보세요." }),
  });
}

/** 여행지 찾기: '도쿄'처럼 분명하면 바로 정하고, 어디인지 모를 때만 이름과 주소를 보고 고르게 한다. again: 정한 곳을 바꾸는 중 */
export function townSearch({ again, onPick }) {
  return searchField({
    // 칸 제목 "여행지 (선택)"이 바로 위에 있으니 검색 칸 이름은 화면 읽기 프로그램에만
    onPick, label: "여행지 검색", labelClass: "visually-hidden", placeholder: "도시 이름 (예: 후쿠오카)",
    guide: again && "원하는 곳이 안 나오면 나라 이름을 같이 적어 보세요.",
    find: (query) => findTowns(query, { townNames, placeDetails, searchPlaces }),
    show: ({ town, places }) => {
      if (town) return { pick: town };
      if (!places.length) return { text: "찾는 곳이 없어요. 나라 이름을 같이 적거나 영어로 적어 보세요." };
      return {
        text: "맞는 곳을 고르세요. 없으면 나라 이름을 같이 적어 보세요.",
        rows: places.map((place) => resultRow(place, onPick)),
      };
    },
  });
}

export { metaOf };
