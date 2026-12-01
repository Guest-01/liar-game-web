<script lang="ts">
  import { amSpectator, game, me, playerList, send } from "../lib/connection.svelte.js";
  import { WORD_CHECK_MS } from "../../shared/constants.js";
  import Timer from "./Timer.svelte";
  import { reducedMotion } from "../fx/motion.js";
  import { phaseElapsed } from "../fx/phaseClock.svelte.js";

  /**
   * 라운드 시작 카드. 점수판에서 곧장 "탭하여 확인"으로 넘어가면 몇 라운드인지,
   * 주제가 무엇인지 볼 틈 없이 다음 판이 시작된다. 페이즈에 막 들어왔을 때만
   * 보인다 — 도중에 다시 들어온 사람(재접속)에게는 띄우지 않는다.
   */
  const INTRO_MS = 1200;
  const clock = phaseElapsed(WORD_CHECK_MS);
  const intro = $derived(!reducedMotion() && clock.ms < INTRO_MS);

  let revealed = $state(false);
  const s = $derived(game.snapshot!);
  const my = $derived(me());
  const checkedCount = $derived(playerList().filter((p) => p.hasCheckedWord).length);
  // 누가 멈춰 있는지 이름으로 보여준다. 상한(WORD_CHECK_MS)이 지나면 서버가 넘긴다
  const pendingNames = $derived(
    playerList().filter((p) => !p.hasCheckedWord).map((p) => p.nickname).join(", "),
  );
</script>

<div class="text-center py-12">
  {#if intro}
    <div class="py-6 fade-in">
      <p class="text-sm text-gray-400 tabular-nums">
        {s.totalRounds > 0 ? `${s.round} / ${s.totalRounds} 라운드` : `${s.round}라운드`}
      </p>
      <p class="text-4xl font-bold mt-3">주제 <span class="text-primary">{s.roundCategory}</span></p>
      <p class="text-sm text-gray-400 mt-4">
        {s.gameMode === "fool" ? "바보 모드 — 라이어도 자신이 라이어인지 모릅니다" : "일반 모드 — 라이어는 제시어를 받지 않습니다"}
      </p>
    </div>
  {:else if amSpectator()}
    <!-- 관전자에게는 제시어가 전송되지도 않는다. 화면에도 자리를 만들지 않는다. -->
    <h2 class="text-2xl font-bold mb-2">제시어 확인 중</h2>
    <div class="mb-3"><Timer /></div>
    <p class="text-sm text-gray-400 mb-8">주제: <span class="text-white font-semibold">{s.roundCategory}</span></p>
    <p class="text-gray-400">참가자들이 제시어를 확인하고 있습니다 ({checkedCount}/{playerList().length})</p>
    {#if pendingNames}<p class="text-sm text-gray-500 mt-1">기다리는 중: {pendingNames}</p>{/if}
  {:else}
  <h2 class="text-2xl font-bold mb-2">당신의 제시어</h2>
  <div class="mb-3"><Timer /></div>
  <p class="text-sm text-gray-400 mb-8">주제: <span class="text-white font-semibold">{s.roundCategory}</span></p>

  {#if !revealed}
    <!-- 탭해야 보인다: 어깨너머 방지 + 긴장감 (F9) -->
    <button onclick={() => (revealed = true)}
            class="px-12 py-8 bg-gray-800 rounded-2xl border-2 border-dashed border-gray-600 hover:bg-gray-750 transition-colors">
      <span class="text-gray-400">탭하여 확인</span>
    </button>
  {:else}
    <div class="fade-in space-y-6">
      {#if my?.amILiar}
        <!-- 36px·좌우 48px로는 폰에서 "당신은 라이어입 / 니다"로 끊긴다. 폰에서는 글자와
             여백을 줄여 한 줄에 넣고, 그래도 좁으면 단어 단위로만 줄을 바꾼다. -->
        <div class="inline-block px-5 sm:px-12 py-8 bg-danger/20 border border-danger rounded-2xl">
          <p class="text-3xl sm:text-4xl font-bold text-danger break-keep">당신은 라이어입니다</p>
          <p class="text-sm text-red-200 mt-2 break-keep">제시어를 유추해서 설명하세요</p>
        </div>
      {:else}
        <!-- "인테리어 디자이너"처럼 한 줄에 안 들어가는 제시어는 띄어쓰기에서 줄을 바꾼다 -->
        <div class="inline-block px-12 py-8 bg-gray-800 rounded-2xl">
          <p class="text-4xl font-bold text-primary break-keep">{my?.myWord}</p>
        </div>
      {/if}

      {#if !my?.hasCheckedWord}
        <div><button onclick={() => send("check-word")}
                     class="px-8 py-3 bg-primary hover:bg-primary/80 rounded-lg font-bold">확인 완료</button></div>
      {:else}
        <p class="text-gray-400">다른 참가자를 기다리는 중… ({checkedCount}/{playerList().length})</p>
        <p class="text-xs text-gray-500">{WORD_CHECK_MS / 1000}초가 지나면 자동으로 넘어갑니다</p>
        {#if pendingNames}<p class="text-sm text-gray-500">아직 확인하지 않음: {pendingNames}</p>{/if}
      {/if}
    </div>
  {/if}
  {/if}
</div>
