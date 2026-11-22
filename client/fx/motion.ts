// "움직임 줄이기" 설정. CSS 애니메이션은 app.css의 미디어 쿼리가 끄고,
// 자바스크립트로 도는 연출(Svelte 전환·타이머로 짠 타임라인)은 여기를 본다.

/** 사용자가 OS·브라우저에서 움직임 줄이기를 켰는가 */
export function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 전환 길이(ms). 움직임 줄이기가 켜져 있으면 0이다. */
export function dur(ms: number): number {
  return reducedMotion() ? 0 : ms;
}
