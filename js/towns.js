// 여행지 찾기: '도쿄'라고 적으면 사람들이 생각하는 도시 도쿄를 한 번에 고른다(순수 함수. 구글은 부르는 쪽이 넘긴다).
// 구글의 첫 답이 늘 그 도시는 아니다. '도쿄'의 첫 답은 도쿄도이고, 그 자리는 스기나미구의 주택가다.
// 규칙은 진짜 답으로 시험한다(tests/town-answers.js).
import { distanceMeters } from "./route.js";

// 찾는 기준 자리(일본부터 발리, 괌까지). 정하지 않으면 구글이 폰이 있는 곳을 기준으로 삼아 '나라'에서 한국 밥집이 나온다
const AROUND = { south: -10, west: 95, north: 46, east: 150 };
const SAME_TOWN_M = 30000;

// 이름 뒤에 이것만 더 붙었으면 같은 곳이다: 오사카 = 오사카시, 하코네 = 하코네마치
const TAIL = /^(시|도|현|부|구|주|성|군|섬|읍|면|마치|조|정|초|무라|촌|손|시티|대도시|특별시|광역시|특별자치도)$/;
// 이름이 같은 시보다 현이 더 알려진 곳(이바라키시는 오사카에 있다)
const PREFECTURES = ["야마나시현", "도치기현", "이바라키현"];

/** 견주는 글자: 띄어쓰기, 대소문자, 영어 글자 위의 기호를 없앤다. "Hội An" = "hoian", "니가타 시" = "니가타시" */
const key = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC")
  .toLowerCase().replaceAll("đ", "d").replace(/[\s·.,'’()-]/g, "");

/** 적은 글자를 낱말로. "도쿄 여행", "도쿄여행"의 '여행'은 이름이 아니다 */
const wordsOf = (text) => text.split(/[\s,·/]+/).map((w) => w.replace(/여행$/, "")).filter(Boolean);

const kindOf = ({ types }) => {
  const is = (...names) => names.some((name) => types.includes(name));
  if (is("locality", "colloquial_area", "postal_town")) return "city";
  if (is("country")) return "country";
  return types.some((t) => t.startsWith("administrative_area_level_")) ? "region" : "part"; // part: 도시 안의 동네
};

/** 이름이 낱말과 같으면 "", 뒤에 시·현 같은 말만 더 붙었으면(또는 적은 쪽에만 붙었으면) 그 말, 다르면 null */
function tailOf(name, word) {
  const [short, long] = name.length <= word.length ? [name, word] : [word, name];
  const tail = long.startsWith(short) ? long.slice(short.length) : null;
  return tail === "" || (tail && TAIL.test(tail)) ? tail : null;
}

/** 이 답이 적은 글자와 맞는지(tailOf의 값). 여러 낱말이면 나머지 낱말("일본")은 그곳의 주소에 있어야 한다 */
function match(entry, words) {
  const name = key(entry.name);
  const where = key(entry.where);
  const whole = tailOf(name, words.join(""));
  if (whole !== null) return whole;
  for (const word of words) {
    const tail = tailOf(name, word);
    if (tail !== null && words.every((w) => w === word || where.includes(w))) return tail;
  }
  return null;
}

/** 도·현·주(where에는 나라만 있다)와 같은 나라에 있는지 */
const sameCountry = (region, entry) => {
  const country = key(region.where);
  const where = key(entry.where);
  return country !== "" && (where.startsWith(country) || where.endsWith(country)); // 한글 주소는 나라가 앞에, 영어 주소는 뒤에 온다
};

/** 도·현·주(region)가 맞았을 때 사람들이 생각하는 곳. 장소 검색에 맡기려면 null */
function townInRegion(region, hits) {
  const name = key(region.entry.name);
  if (PREFECTURES.includes(name)) return region.entry;
  // 현 전체는 섬들이 850km에 흩어져 있어 바다뿐이고, 오키나와시는 나하가 아니다
  if (name === "오키나와현") return hits.find((hit) => key(hit.entry.name) === "나하시")?.entry ?? region.entry;
  // 여기에는 섬 전체만 있고 그 자리는 산속이다. 장소 검색은 세부 시티를 준다
  if (name === "세부" || name === "cebu") return null;
  const cities = hits.filter((hit) => hit.kind === "city" && sameCountry(region.entry, hit.entry));
  const ahead = hits.slice(0, hits.indexOf(region));
  const city = cities.find((hit) => hit.tail === "" || hit.tail === "시") // 도쿄도 → 도쿄, 나가노현 → 나가노시
    ?? cities.find((hit) => ahead.includes(hit)); // 베니스(주) → 베네치아: 구글이 더 앞에 둔 도시
  return (city ?? region).entry;
}

/**
 * 도시 이름 찾기의 답 [{ placeId, name, where, types }]에서 사람들이 생각하는 곳을 고른다. 분명하지 않으면 null
 */
export function pickTown(text, found) {
  const words = wordsOf(text).map(key).filter(Boolean);
  if (!words.length || !found.length) return null;
  const hits = found.map((entry) => ({ entry, kind: kindOf(entry), tail: match(entry, words) }));

  const [top] = hits;
  const topName = key(top.entry.name);
  const first = hits.find((hit) => hit.tail !== null && hit.kind !== "part");
  if (first) {
    // 첫 답이 글자가 더 붙은 다른 곳이면(코론젤렌 다음에 인도의 코론) 이름만 같은 먼 마을일 수 있다
    const doubtful = top.tail === null && (top.kind === "city" || top.kind === "part") && topName.startsWith(words.join(""));
    if (doubtful) return null;
    return first.kind === "region" ? townInRegion(first, hits) : first.entry;
  }

  // 도시 안의 동네: 긴자, 하카타(하카타구). 이름이 같은 동네가 둘이면 알 수 없다
  const parts = hits.filter((hit) => hit.kind === "part" && (hit.tail === "" || hit.tail === "구"));
  if (parts.length) return parts.length === 1 ? parts[0].entry : null;

  // 다르게 적은 같은 곳: 호치민 → 호찌민시, 상해 → 상하이
  const only = top.kind !== "part" && hits.every((hit) => hit === top || hit.kind === "part");
  return words.length === 1 && only && !topName.startsWith(words[0]) && !words[0].includes(topName) ? top.entry : null;
}

const hangul = (text) => /[가-힣]/.test(text);

/**
 * 적은 그대로의 이름("오사카시"보다 "오사카"). 나라 이름은 뺀다: 화면에 따로 보인다.
 * where: 구글은 적은 나라 이름으로 주소를 시작한다. "호주 시드니"의 답은 "호주 뉴사우스웨일스 주"이고 장소 정보의 나라는 오스트레일리아다
 */
function typedName(text, place, where = "") {
  const [country] = where.split(" ");
  return wordsOf(text).filter((w) => w !== place.country && w !== country).join(" ") || place.name;
}

/** 첫 답 가까이에 절반 넘게 모여 있으면 그 동네를 적은 것이다. 밥집이 먼저 나오면 동네 이름이 아니다 */
function oneTown(places) {
  const [first] = places;
  if (!first || ["food", "cafe", "bar"].includes(first.group)) return false;
  return places.filter((p) => distanceMeters(first, p) <= SAME_TOWN_M).length > places.length / 2;
}

/**
 * 여행지를 찾는다. 분명하면 { town: 장소 }, 아니면 사용자가 고르게 { places: [장소, …] }(하나도 없으면 []).
 * google = { townNames(text, box), placeDetails(placeId), searchPlaces(text, bias) }
 */
export async function findTowns(text, google) {
  const names = await google.townNames(text, AROUND).catch(() => []); // 이것만 안 되면 장소 검색으로 찾는다
  const town = pickTown(text, names);
  if (town) {
    const place = await google.placeDetails(town.placeId);
    return { town: { ...place, name: hangul(text) ? typedName(text, place, town.where) : place.name } };
  }
  const places = await google.searchPlaces(text, { box: AROUND });
  if (!oneTown(places)) return { places };
  const [first] = places;
  return { town: { ...first, name: hangul(text) || places.length > 1 ? typedName(text, first) : first.name } };
}
