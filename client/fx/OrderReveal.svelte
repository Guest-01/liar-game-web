<script lang="ts">
  /**
   * 발언 순서 추첨 — 하이라이트가 점점 느려지다 **첫 설명자에서** 멈추고, 멈춘 뒤에는
   * 목록이 실제 발언 순서로 재정렬되며 번호가 붙는다.
   *
   * 이 연출 때문에 첫 설명자가 시간을 손해보지 않도록 서버가 `order-reveal`
   * 페이즈를 따로 둔다 (설명 제한시간은 그 뒤에 시작한다).
   *
   * 타임라인은 **마운트될 때 한 번** 정하고, 그 뒤로는 흐른 시간만으로 그린다
   * (phaseClock.svelte.ts). 예전에는 effect가 스냅샷에 반응해서 채팅 한 줄에 추첨이
   * 처음부터 다시 돌았고, 결과를 보여주지 못한 채 다음 화면으로 넘어갔다.
   */
  import { untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { game, playerList } from "../lib/connection.svelte.js";
  import { ORDER_REVEAL_MS } from "../../shared/constants.js";
  import { dur, reducedMotion } from "./motion.js";
  import { phaseElapsed } from "./phaseClock.svelte.js";
  import { buildSpin, spinAt } from "./spin.js";

  const s = $derived(game.snapshot!);
  const order = $derived(s.descriptionOrder);
  const players = $derived(playerList());

  const clock = phaseElapsed(ORDER_REVEAL_MS);
  // 누구에게 멈출지는 시작할 때 정해져 있다 (서버가 순서를 이미 보냈다)
  const spin = untrack(() => {
    const list = playerList();
    const first = game.snapshot!.descriptionOrder[0];
    return buildSpin(list.length, list.findIndex((p) => p.id === first), ORDER_REVEAL_MS);
  });
  // 움직임 줄이기: 돌리지 않고 결과를 바로 보여준다
  const still = reducedMotion();
  const now = $derived(still ? { index: 0, settled: true } : spinAt(spin, clock.ms));
  const settled = $derived(now.settled);

  /** 멈추기 전에는 입장 순서, 멈춘 뒤에는 발언 순서 */
  const rows = $derived(
    settled
      ? order.map((id) => players.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p)
      : players,
  );
  const highlightId = $derived(
    settled ? order[0] : players[players.length > 0 ? now.index % players.length : 0]?.id,
  );
</script>

<div class="text-center py-8 space-y-6">
  <h2 class="text-2xl font-bold">{settled ? "발언 순서" : "발언 순서를 정하는 중…"}</h2>

  <ol class="max-w-sm mx-auto space-y-2">
    {#each rows as p, i (p.id)}
      <li animate:flip={{ duration: dur(400) }}
          class="flex items-center gap-3 px-4 py-3 rounded-xl text-lg transition-colors duration-100
                 {p.id === highlightId
                   ? (settled ? 'bg-primary pulse-border border' : 'bg-secondary')
                   : (settled ? 'bg-gray-800' : 'bg-gray-800 text-gray-400')}">
        <span class="w-6 shrink-0 font-bold tabular-nums {settled ? '' : 'text-gray-600'}">
          {settled ? i + 1 : "?"}
        </span>
        <span class="flex-1 text-left truncate">{p.nickname}</span>
      </li>
    {/each}
  </ol>

  <!-- 자리를 미리 잡아 둔다. 멈춘 뒤에 줄이 생기면 그만큼 아래가 밀린다 -->
  <p class="text-lg h-7">
    {#if settled}
      <span class="fade-in inline-block">
        <span class="font-bold text-primary">{rows[0]?.nickname}</span>님부터 시작합니다
      </span>
    {/if}
  </p>
</div>
