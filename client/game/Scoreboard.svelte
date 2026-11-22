<script lang="ts">
  import { untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { game, isHost, playerList, send } from "../lib/connection.svelte.js";
  import { dur, reducedMotion } from "../fx/motion.js";
  import NextButton from "./NextButton.svelte";
  import { SCORE_RULES, canStartMatch, explainRoundDelta, isMatchOver, rank } from "../../shared/rules.js";
  import { MIN_PLAYERS } from "../../shared/constants.js";

  const s = $derived(game.snapshot!);
  const voided = $derived(s.roundEndReason === "voided");
  /**
   * 점수가 더해지는 모습을 세 박자로 보여준다. 결과만 놓으면 누가 올라갔는지 읽어야 안다.
   *
   *   0  직전 점수와 직전 순위 (+N 배지가 붙어 있다)
   *   1  점수가 더해진다 (바뀐 숫자가 한 번 튄다)
   *   2  새 순위로 자리가 바뀐다
   *
   * 마운트될 때 한 번만 돈다 — 스냅샷에 반응하게 두면 채팅이 올 때마다 다시 돈다
   * (fx/phaseClock.svelte.ts). 점수 변동이 없거나 움직임 줄이기면 바로 최종 모습이다.
   */
  const animated = untrack(() => !reducedMotion() && playerList().some((p) => p.roundDelta > 0));
  let beat = $state(animated ? 0 : 2);
  $effect(() => {
    if (!animated) return;
    const t1 = setTimeout(() => (beat = 1), 600);
    const t2 = setTimeout(() => (beat = 2), 1300);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  });

  // 순위는 2박까지 직전 점수로 매긴다. 화면의 숫자는 1박부터 새 점수다.
  const ranked = $derived(
    rank(playerList().map((p) => ({ ...p, total: p.score, score: beat >= 2 ? p.score : p.score - p.roundDelta }))),
  );
  // "왜 +N인가" — 라운드 결과에서 이미 공개된 라이어 정체와 승자로 역산한다
  const reasons = (p: { id: string; roundDelta: number }) =>
    voided ? [] : explainRoundDelta({
      delta: p.roundDelta,
      isLiar: p.id === s.revealedLiarId,
      winner: s.roundWinner,
    });
  const matchOver = $derived(!voided && isMatchOver(s.round, s.totalRounds));

  // 결과 화면 사이에 사람이 빠져 최소 인원이 안 되면 서버가 매치를 마친다
  const short = $derived(!canStartMatch(playerList().length));

  const label = $derived(
    short ? "최종 결과 보기"
    : voided ? "라운드 다시 시작"
    : matchOver ? "최종 결과 보기"
    : `${s.round + 1}라운드 시작`,
  );
</script>

<div class="py-8 space-y-6">
  <div class="text-center">
    <h2 class="text-2xl font-bold">점수판</h2>
    <p class="text-sm text-gray-400 mt-1">
      {#if voided}
        무효 라운드 — 점수 변동 없음 (라운드 수를 소모하지 않습니다)
      {:else if s.totalRounds > 0}
        {s.round} / {s.totalRounds} 라운드
      {:else}
        {s.round}라운드 완료 · 무제한 매치
      {/if}
    </p>
  </div>

  <ol class="max-w-md mx-auto space-y-2">
    {#each ranked as p (p.id)}
      <li animate:flip={{ duration: dur(400) }}
          class="flex items-center gap-3 px-4 py-3 rounded-xl
                 {p.id === game.mySessionId ? 'bg-primary/20 border border-primary/40' : 'bg-gray-800'}">
        <span class="w-8 text-center font-bold text-gray-400">{p.place}</span>
        <span class="flex-1 min-w-0">
          <span class="block truncate">
            {p.nickname}
            {#if p.id === game.mySessionId}<span class="text-xs text-primary">(나)</span>{/if}
          </span>
          {#if reasons(p).length > 0}
            <span class="block text-xs text-gray-400 truncate">
              {reasons(p).map((r) => `${r.label} +${r.points}`).join(" · ")}
            </span>
          {/if}
        </span>
        {#if p.roundDelta > 0}
          <span class="text-success text-sm font-semibold tabular-nums">+{p.roundDelta}</span>
        {/if}
        <span class="w-10 text-right text-xl font-bold tabular-nums"
              class:nomination-pulse={beat === 1 && p.roundDelta > 0}>
          {beat >= 1 ? p.total : p.total - p.roundDelta}
        </span>
      </li>
    {/each}
  </ol>

  <!-- 점수 기준. 결과만 보여주면 왜 누구는 +2이고 누구는 0인지 알 수 없다 -->
  <dl class="max-w-md mx-auto px-4 py-3 rounded-xl bg-gray-800/50 text-xs text-gray-400 space-y-1">
    <dt class="font-semibold text-gray-300 mb-1">점수 기준</dt>
    {#each SCORE_RULES as r (r.label)}
      <dd class="flex justify-between gap-3">
        <span>{r.label}</span><span class="tabular-nums text-gray-300">+{r.points}</span>
      </dd>
    {/each}
  </dl>

  {#if short}
    <p class="text-center text-sm text-warning">
      인원이 부족해 다음 라운드를 시작할 수 없습니다 (최소 {MIN_PLAYERS}명).
      누가 더 들어오면 이어서 할 수 있습니다.
    </p>
  {/if}

  <div class="text-center">
    <NextButton {label} waiting="호스트가 다음으로 넘기기를 기다리는 중…" />
    <!-- 무제한 매치는 끝나는 라운드가 없다. 호스트가 여기서 끝내야 최종 순위로 간다 -->
    {#if isHost() && s.totalRounds === 0 && !short}
      <div class="mt-3">
        <button onclick={() => send("end-match")}
                class="px-4 py-2 text-sm text-gray-300 bg-gray-700 hover:bg-gray-600 rounded-lg">
          여기서 매치 끝내기
        </button>
      </div>
    {/if}
  </div>
</div>
