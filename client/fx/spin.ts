// 발언 순서 추첨의 타임라인. 순수 함수 — 시각을 주면 그 순간의 모습이 나온다.

/** 돌기 시작하기 전 잠깐 */
export const SPIN_START_MS = 200;
/** 첫 발언자에게 멈춘 뒤, 목록이 재정렬되기 전에 "여기서 멈췄다"를 보여주는 시간 */
export const SPIN_LAND_PAUSE_MS = 300;
/** 재정렬(0.4초)과 결과를 읽을 시간. 예전에는 0.2초뿐이라 재정렬이 중간에 잘렸다 */
export const SPIN_HOLD_MS = 900;

export type Spin = {
  /** 참가자 수 */
  count: number;
  /** 하이라이트가 한 칸씩 넘어가는 시각들 (페이즈 시작 기준 ms, 오름차순) */
  times: number[];
  /** 이 시각부터는 결과(발언 순서로 재정렬된 목록)를 보여준다 */
  settleAt: number;
};

/**
 * 추첨 타임라인을 만든다.
 *
 * ★ 마지막 걸음이 **실제 첫 발언자**에게 닿도록 걸음 수를 정한다. 걸음 수가
 * 고정이던 때는 4명이면 늘 세 번째로 들어온 사람에서 멈춘 뒤, 첫 발언자로
 * 순간이동했다 — "추첨"이 결과와 무관했다.
 *
 * @param count       참가자 수
 * @param targetIndex 첫 발언자의 목록상 위치 (0부터)
 * @param totalMs     페이즈 전체 길이
 */
export function buildSpin(count: number, targetIndex: number, totalMs: number): Spin {
  const n = Math.max(1, count);
  const target = ((Math.max(0, targetIndex) % n) + n) % n;
  const settleAt = Math.max(0, totalMs - SPIN_HOLD_MS);
  if (n === 1) return { count: n, times: [], settleAt };

  // 적어도 한 바퀴 반은 돈 뒤, 마지막 걸음이 target에 닿는 가장 작은 걸음 수
  let steps = Math.max(8, Math.ceil(n * 1.5));
  while (steps % n !== target) steps += 1;

  // 걸음 간격이 점점 길어진다 (감속). 마지막 걸음은 settleAt보다 조금 앞에 둔다.
  const weights = Array.from({ length: steps }, (_, i) => 1 + i * 0.35);
  const sum = weights.reduce((a, b) => a + b, 0);
  const span = Math.max(0, settleAt - SPIN_LAND_PAUSE_MS - SPIN_START_MS);
  const times: number[] = [];
  let at = SPIN_START_MS;
  for (const w of weights) {
    at += (w / sum) * span;
    times.push(at);
  }
  return { count: n, times, settleAt };
}

/** 그 시각에 하이라이트가 있는 위치와, 결과를 보여줄 때가 됐는지 */
export function spinAt(spin: Spin, elapsedMs: number): { index: number; settled: boolean } {
  let taken = 0;
  while (taken < spin.times.length && spin.times[taken]! <= elapsedMs) taken += 1;
  return { index: taken % spin.count, settled: elapsedMs >= spin.settleAt };
}
