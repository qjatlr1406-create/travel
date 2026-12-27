// 일정이 들어 있는 곳: 날짜마다 한 목록, 그리고 날짜를 아직 안 정한 '가고 싶은 곳'(trip.wishes).
// 일정을 다루는 함수들은 날짜 자리에 WISH를 받으면 가고 싶은 곳으로 안다.

export const WISH = "wish";

/** 그 날(또는 가고 싶은 곳)의 일정 목록. 없는 날이면 undefined */
export const itemsOn = (trip, date) => (date === WISH ? trip.wishes : trip.days[date]?.items);

/** [날짜, 일정 목록] 모두: 날짜순, 가고 싶은 곳은 끝 */
export const itemLists = (trip) => [
  ...Object.keys(trip.days).sort().map((date) => [date, trip.days[date].items]),
  [WISH, trip.wishes ?? []],
];

export const allItems = (trip) => itemLists(trip).flatMap(([, items]) => items);
