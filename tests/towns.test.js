import { test } from "node:test";
import assert from "node:assert/strict";
import { pickTown, findTowns } from "../js/towns.js";
import { answersFor } from "./town-answers.js";

/** 적은 글자에 구글이 준 진짜 답에서 고른 곳: "도쿄 (일본 도쿄도)". 못 고르면 null */
const picked = (text) => {
  const town = pickTown(text, answersFor(text));
  return town && (town.where ? `${town.name} (${town.where})` : town.name);
};
const check = (table) => {
  for (const [text, expected] of Object.entries(table)) assert.equal(picked(text), expected, text);
};

test("pickTown: 도쿄 is the city people mean, not the prefecture Google answers first", () => {
  assert.equal(picked("도쿄"), "도쿄 (일본 도쿄도)");
});

test("pickTown takes the city over the prefecture of the same name", () => {
  check({
    오사카: "오사카시 (일본 오사카부)", 후쿠오카: "후쿠오카시 (일본 후쿠오카현)", 삿포로: "삿포로시 (일본 홋카이도)",
    나라: "나라시 (일본 나라현)", 나가노: "나가노시 (일본 나가노현)", 구마모토: "구마모토시 (일본 구마모토현)",
    니가타: "니가타 시 (일본 니이가타현)", 워싱턴: "워싱턴 (미국 워싱턴 DC)", 타이난: "타이난 시 (대만 타이난 둥 구 Daxue Village)",
  });
});

test("pickTown takes the city in the country Google puts first, not a far village with exactly that name", () => {
  check({ 고치: "고치시 (일본 고치현)" });
});

test("pickTown takes the city Google puts before a region of that name", () => {
  check({ 베니스: "베네치아 (이탈리아)", 포르투: "포르토 (포르투갈)" });
});

test("pickTown takes 나하 for 오키나와: the whole prefecture is mostly sea", () => {
  check({ 오키나와: "나하시 (일본 오키나와현)" });
  const [prefecture] = answersFor("오키나와");
  assert.equal(pickTown("오키나와", [prefecture]), prefecture, "나하가 답에 없으면 현이라도");
});

test("pickTown leaves 세부 to the place search, which knows the city", () => {
  check({ 세부: null, "필리핀 세부": null, Cebu: null });
});

test("pickTown keeps the prefecture when it is the better known one, or has no such city", () => {
  check({
    야마나시: "야마나시현 (일본)", 도치기: "도치기현 (일본)", 이바라키: "이바라키현 (일본)",
    군마: "군마현 (일본)", 이와테: "이와테현 (일본)",
  });
});

test("pickTown keeps islands and countries", () => {
  check({
    발리: "발리 (인도네시아)", 괌: "괌", 싱가포르: "싱가포르", 조지아: "조지아",
    우즈베키스탄: "우즈베키스탄", // 타슈켄트 안에 이름이 같은 동네가 있다
  });
});

test("pickTown knows small towns and wards", () => {
  check({
    하코네: "하코네마치 (일본 가나가와현)", 비에이: "비에이조 (일본 홋카이도)", 이즈: "이즈시 (일본 시즈오카현)",
    다낭: "다낭 (베트남 다낭 Hai Chau)", 신주쿠: "신주쿠구 (일본 도쿄도)", 긴자: "긴자 (일본 도쿄도 주오구)", 하카타: "하카타구 (일본 후쿠오카현 후쿠오카시)",
  });
});

test("pickTown accepts another spelling when Google has one answer only", () => {
  check({
    호치민: "호찌민시 (베트남 Ho Chi Minh)", 상해: "상하이 (중국 상하이 시)", 나트랑: "Nha Trang (칸호아 베트남)",
    대련: "다롄 시 (중국 랴오닝 성)", 가와구치코: "후지카와구치코마치 (일본 야마나시현)",
  });
});

test("pickTown gives up when the answers are other places", () => {
  check({
    호이안: null, // 답이 없다
    보라카이: null, 마우이: null, 시코쿠: null, // 글자가 더 붙은 다른 곳: 보라카이 그랜트(인도), 마우이거(인도), 시코쿠추오시
    산토리니: null, 시라카와고: null, 크라비: null, // 적은 글자의 일부만 같은 곳: 리니(미국), 시라카와(도쿄), 크라(인도)
    하롱베이: null, // 비슷한 도시 여럿: 롱 베이(자메이카), 베이징 …
    심천: null, // 한국의 길 이름뿐이다: 심천공원길
    유후인: null, 사파: null,
    기노사키: null, // 이름이 같은 동네가 두 곳
  });
});

test("pickTown doubts a city that comes after another place with a longer name", () => {
  // 구글의 첫 답은 코론젤렌(나이지리아), 아리산다(인도)이고, 이름이 똑같은 곳은 인도의 마을이다
  check({ 코론: null, 아리산: null });
});

test("pickTown reads the country or city written next to the name", () => {
  check({
    "일본 도쿄": "도쿄 (일본 도쿄도)", "베트남 다낭": "다낭 (베트남 다낭 Hai Chau)", "뉴욕 맨해튼": "맨해튼 (미국 뉴욕주 뉴욕)",
    "도쿄 신주쿠": "신주쿠구 (일본 도쿄도)", "도쿄 여행": "도쿄 (일본 도쿄도)", 도쿄여행: "도쿄 (일본 도쿄도)",
  });
});

test("pickTown does not ignore a word it cannot explain", () => {
  check({ "베트남 달랏": null, "코론 팔라완": null, "오사카 교토": null, "하노이 사파": null, "사파 베트남": null });
});

test("pickTown reads English names, with or without accents", () => {
  check({
    tokyo: "Tokyo (도쿄도 일본)", "New York": "New York (뉴욕주 미국)",
    "Da Nang": "Đà Nẵng (Hai Chau, 다낭 베트남)", "Hoi An": "Hội An (다낭 베트남)",
  });
});

test("pickTown does not mind a 시 or 섬 that Google leaves out or writes apart", () => {
  check({ 도쿄시: "도쿄 (일본 도쿄도)", 발리섬: "발리 섬 (인도네시아)" });
});

test("pickTown returns null for no answers", () => {
  assert.equal(pickTown("도쿄", []), null);
});

// ---- findTowns: 구글에 묻는 순서 ----
const place = (name, lat, lng, more = {}) => ({
  placeId: `id-${name}`, name, address: "", lat, lng, category: "기타", group: "etc", area: "", country: "일본", ...more,
});
/** 구글 흉내: 부른 것을 적어 둔다. 답이 Error면 실패한다 */
function google({ names = [], details = null, places = [] }) {
  const calls = [];
  const answer = (value) => (value instanceof Error ? Promise.reject(value) : Promise.resolve(structuredClone(value)));
  return {
    calls,
    townNames: (text, box) => (calls.push(["townNames", text, box]), answer(names)),
    placeDetails: (id) => (calls.push(["placeDetails", id]), answer(details)),
    searchPlaces: (text, bias) => (calls.push(["searchPlaces", text, bias]), answer(places)),
  };
}
const asked = (g) => g.calls.map(([name]) => name);

test("findTowns picks the city at once, under the name that was typed", async () => {
  const g = google({ names: answersFor("오사카"), details: place("오사카시", 34.69, 135.5) });
  assert.deepEqual(await findTowns("오사카", g), { town: place("오사카시", 34.69, 135.5, { name: "오사카" }) });
  assert.deepEqual(g.calls.map((c) => c.slice(0, 2)), [["townNames", "오사카"], ["placeDetails", "오사카#0"]]);
});

test("findTowns leaves the country and '여행' out of the name, and keeps the other words", async () => {
  const nameFor = async (text, details) => (await findTowns(text, google({ names: answersFor(text), details }))).town.name;
  assert.equal(await nameFor("일본 도쿄", place("도쿄", 35.68, 139.77)), "도쿄");
  assert.equal(await nameFor("도쿄 여행", place("도쿄", 35.68, 139.77)), "도쿄");
  assert.equal(await nameFor("도쿄여행", place("도쿄", 35.68, 139.77)), "도쿄");
  assert.equal(await nameFor("도쿄 신주쿠", place("신주쿠구", 35.69, 139.7)), "도쿄 신주쿠");
  // 구글이 다르게 부르는 나라: 주소는 적은 대로(호주 …) 주지만, 장소 정보의 나라 이름은 오스트레일리아다
  assert.equal(await nameFor("호주 시드니", place("시드니", -33.87, 151.21, { country: "오스트레일리아" })), "시드니");
  assert.equal(await nameFor("터키 이스탄불", place("이스탄불", 41.01, 28.98, { country: "튀르키예" })), "이스탄불");
  assert.equal(await nameFor("괌", place("괌", 13.38, 144.7, { country: "괌" })), "괌");
});

test("findTowns shows Google's Korean name for a city typed in English", async () => {
  const { town } = await findTowns("tokyo", google({ names: answersFor("tokyo"), details: place("도쿄", 35.68, 139.77) }));
  assert.equal(town.name, "도쿄");
});

test("findTowns asks the place search when Google does not know the name as a city", async () => {
  const g = google({ names: answersFor("보라카이"), places: [place("보라카이 섬", 11.97, 121.92, { country: "필리핀" })] });
  const { town } = await findTowns("보라카이", g);
  assert.deepEqual([town.name, town.country], ["보라카이", "필리핀"]);
  assert.deepEqual(asked(g), ["townNames", "searchPlaces"]);
  const english = await findTowns("boracay", google({ places: [place("보라카이 섬", 11.97, 121.92)] }));
  assert.equal(english.town.name, "보라카이 섬", "영어로 적었으면 구글의 한글 이름");
});

test("findTowns asks both searches around the same fixed box, so the answer does not depend on where the phone is", async () => {
  const g = google({});
  await findTowns("호이안", g);
  const [, , box] = g.calls[0];
  assert.deepEqual(g.calls[1], ["searchPlaces", "호이안", { box }]);
  assert.ok(box.east - box.west < 180, "구글은 180도보다 넓은 네모를 받지 않는다");
  for (const [lat, lng] of [[35.7, 139.8], [1.35, 103.8], [-8.4, 115.2], [13.4, 144.8]]) {
    assert.ok(box.south < lat && lat < box.north && box.west < lng && lng < box.east, `${lat},${lng}`);
  }
});

test("findTowns takes sights that lie together as that town", async () => {
  // '호이안'의 진짜 답: 구시가지의 다리, 야시장 …, 24km 떨어진 한 곳
  const sights = [["Japanese Bridge", 15.877, 108.326], ["호이안 야시장", 15.876, 108.327], ["안방 해변", 15.913, 108.34], ["오행산", 16.003, 108.263]]
    .map(([name, lat, lng]) => place(name, lat, lng, { country: "베트남", group: "sight" }));
  const { town } = await findTowns("호이안", google({ places: sights }));
  assert.deepEqual([town.name, town.country, town.lat, town.lng], ["호이안", "베트남", 15.877, 108.326]);
  const withCountry = await findTowns("베트남 달랏", google({ names: answersFor("베트남 달랏"), places: sights }));
  assert.equal(withCountry.town.name, "달랏", "장소 검색으로 찾아도 나라 이름은 뺀다");
  const latin = await findTowns("da lat", google({ places: sights }));
  assert.equal(latin.town.name, "da lat", "명소 이름이 여행지 이름이 되지 않는다");
});

test("findTowns lets the person choose when the answers are far apart", async () => {
  // '사파'의 진짜 답: 필리핀 여기저기의 작은 마을
  const villages = [[14.758, 120.543], [14.318, 120.759], [14.618, 121.17], [14.622, 121.17], [14.415, 120.85]]
    .map(([lat, lng], i) => place(`사파 ${i}`, lat, lng, { country: "필리핀" }));
  assert.deepEqual(await findTowns("사파", google({ names: answersFor("사파"), places: villages })), { places: villages });
  const two = [place("가", 35, 135), place("나", 36, 139)];
  assert.deepEqual(await findTowns("호이안", google({ places: two })), { places: two });
});

test("findTowns does not take a restaurant for a town, even the only answer", async () => {
  const noodles = [place("흑석호치민", 37.509, 126.962, { country: "대한민국", group: "food" })];
  assert.deepEqual(await findTowns("호이안", google({ places: noodles })), { places: noodles });
});

test("findTowns still searches when the city lookup fails, and fails when everything does", async () => {
  const down = new Error("maps: error");
  const { town } = await findTowns("롬복", google({ names: down, places: [place("롬복 섬", -8.65, 116.32, { country: "인도네시아" })] }));
  assert.equal(town.name, "롬복");
  await assert.rejects(findTowns("롬복", google({ names: down, places: down })));
  await assert.rejects(findTowns("도쿄", google({ names: answersFor("도쿄"), details: down })));
});

test("findTowns returns nothing for a name nobody knows", async () => {
  assert.deepEqual(await findTowns("없는곳", google({})), { places: [] });
});
