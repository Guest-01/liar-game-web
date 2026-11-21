// 슬라이딩 윈도 속도 제한. 서버(강제)와 클라이언트(안내)가 같은 규칙을 쓴다.

/**
 * `windowMs` 안에 `max`번까지 허용한다.
 *
 * @param times 호출자가 보관하는 "최근 허용된 시각" 목록. 이 함수가 고친다.
 * @returns 허용되면 true (그리고 시각을 기록한다)
 */
export function allowRate(times: number[], now: number, max: number, windowMs: number): boolean {
  while (times.length > 0 && now - times[0]! >= windowMs) times.shift();
  if (times.length >= max) return false;
  times.push(now);
  return true;
}
