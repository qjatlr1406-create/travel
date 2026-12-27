// 구글 지도 키(브라우저용이라 공개된다).
// 구글 콘솔에서 웹사이트(qjatlr1406-create.github.io, localhost:8123)와 API 두 개(Maps JavaScript API, Places API (New))로 묶어 두었다.
export const GOOGLE_MAPS_KEY = "AIzaSyAG7CKkvIhDL8Hi8m6Hsg_9j1LFY0Qn1x0";

// '같이 보기'의 저장소(Firebase Realtime Database) 주소. 비밀이 아니다: 방 번호를 모르면 읽지도 쓰지도 못하고(firebase/database.rules.json),
// 내용은 폰에서 잠가서 올린다. 문제가 생기면 이 주소를 비워 새 버전을 올린다. 같이 보기만 꺼지고 여행은 그대로다.
export const SYNC_URL = "https://routeon-f60ae-default-rtdb.asia-southeast1.firebasedatabase.app";

// 날씨 예보(Open-Meteo)를 받는 주소. 가입과 키가 없고 개인용은 무료다(하루 1만 번까지). 문제가 생기면 비운다: 날씨만 사라진다.
export const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
