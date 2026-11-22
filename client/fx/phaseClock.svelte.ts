import { untrack } from "svelte";
import { game } from "../lib/connection.svelte.js";

/**
 * 지금 페이즈가 시작된 뒤 흐른 시간(ms). 연출 타임라인은 이것 하나로 그린다.
 *
 * ★ 연출을 `$effect` 안에서 타이머 사슬로 짜지 말 것. 두 가지로 깨졌다 (2026-11-22 재현).
 *
 *   1. effect가 스냅샷을 읽으면 **서버 상태가 바뀔 때마다** 다시 돈다. 채팅 한 줄에
 *      순서 추첨이 처음부터 다시 돌았고, 개표 카운트다운이 3초에서 5초로 돌아갔다.
 *      개표는 사람들이 가장 많이 채팅하는 순간이다.
 *   2. 타이머 사슬은 한 번 밀리면 끝까지 밀린다. 추첨은 2.8초 중 2.5초를 썼고
 *      결말을 보여줄 시간이 0.2초였다. 느린 기기나 백그라운드 탭에서는 결말이 잘렸다.
 *
 * 여기서는 **마운트될 때 한 번** 서버가 준 남은 시간으로 시작점을 잡고, 그 뒤로는
 * 로컬 시계만 본다. 연출은 "지금 몇 ms인가"의 순수 함수로 그리므로, 타이머가
 * 늦게 돌아도 중간 프레임만 빠질 뿐 결말은 제시간에 온다. 페이즈 도중에 들어온
 * 사람(재접속)은 처음부터가 아니라 그 시점부터 본다.
 *
 * @param totalMs 이 페이즈의 전체 길이
 */
export function phaseElapsed(totalMs: number): { readonly ms: number } {
  // remainingMs는 스냅샷을 받을 때 연결 계층이 갱신한다. 의존성으로 잡히면 안 된다.
  const offset = Math.max(0, totalMs - untrack(() => game.remainingMs));
  const startedAt = performance.now();
  let ms = $state(offset);

  $effect(() => {
    const id = setInterval(() => { ms = offset + (performance.now() - startedAt); }, 40);
    return () => clearInterval(id);
  });

  return { get ms() { return ms; } };
}
