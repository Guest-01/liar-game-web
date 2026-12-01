<script lang="ts">
  import { game, nicknameOf, playerList, send } from "../lib/connection.svelte.js";
  import { DESCRIPTION_MAX } from "../../shared/constants.js";
  import { typingMsPerChar } from "../../shared/rules.js";
  import Timer from "./Timer.svelte";
  import Typewriter from "../fx/Typewriter.svelte";
  import { reducedMotion } from "../fx/motion.js";

  let text = $state("");
  const s = $derived(game.snapshot!);
  const currentId = $derived(s.descriptionOrder[s.currentDescriberIndex] ?? "");
  const myTurn = $derived(currentId === game.mySessionId && s.phase === "description");
  // description-reveal 동안 방금 제출된 설명을 한 글자씩 보여준다
  const revealing = $derived(s.phase === "description-reveal");

  // 내 차례가 오면 입력창이 화면 안에 오게 한다. 인원이 많으면 목록 아래로 밀려
  // 폰에서는 스크롤해야 보인다. myTurn은 값이 바뀔 때만 다시 돈다.
  let form = $state<HTMLFormElement | null>(null);
  $effect(() => {
    if (myTurn) form?.scrollIntoView?.({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
  });

  function submit(e: Event) {
    e.preventDefault();
    send("submit-description", { text: text.trim() });
    text = "";
  }
</script>

<div class="space-y-6">
  <div class="flex items-center justify-between">
    <h2 class="text-xl font-bold">한줄 설명</h2>
    <Timer />
  </div>

  <!--
    폰: 닉네임 한 줄, 그 아래 설명 (토론 화면과 같은 모양). 닉네임 칸이 옆에 있으면
        설명 칸이 130px쯤으로 좁아져 100자 설명이 8줄이 된다.
    넓은 화면(sm 이상): 순번·닉네임·설명이 한 줄. 닉네임 열은 고정폭이 아니라 **가장 긴
        닉네임의 폭**이다 (subgrid로 모든 줄이 같은 열을 쓴다) — 고정폭 96px은 10자
        닉네임을 5자에서 잘랐다. 닉네임은 10자까지라 열이 160px을 넘지 않는다.
    설명 칸의 min-w-0이 없으면 띄어쓰기 없는 긴 글이 카드 밖으로 나간다 (체크리스트 K4).
    subgrid에서는 카드의 좌우 여백(px-4)이 **양 끝 열에서 빠진다** — 순번 열을
    2.5rem(여백 1rem + 순번 1.5rem)으로 잡아야 순번에 1.5rem이 남는다. 열 간격도 바깥
    grid와 같게 둔다(gap-x-3). 다르면 그 차이의 절반이 칸에서 또 빠져 "10"이 잘린다.
  -->
  <ol class="grid gap-y-2 sm:gap-x-3 sm:grid-cols-[2.5rem_auto_minmax(0,1fr)]">
    {#each s.descriptionOrder as id, i (id)}
      <li class="grid grid-cols-[1.5rem_minmax(0,1fr)] sm:grid-cols-subgrid sm:col-span-3 gap-x-3 items-start px-4 py-3 rounded-lg
                 {i === s.currentDescriberIndex ? 'bg-primary/20 pulse-border border' : 'bg-gray-800'}">
        <span class="text-gray-500 tabular-nums">{i + 1}</span>
        <span class="font-semibold min-w-0 break-words sm:whitespace-nowrap">{nicknameOf(id)}</span>
        <span class="text-gray-300 min-w-0 break-words col-start-2 sm:col-start-3 text-sm sm:text-base">
          {#if revealing && i === s.currentDescriberIndex}
            {@const text = playerList().find((p) => p.id === id)?.description ?? ""}
            <!-- 긴 설명도 연출 시간 안에 다 찍히도록 간격을 줄인다 -->
            <Typewriter {text} msPerChar={typingMsPerChar([...text].length)} />
          {:else}
            {playerList().find((p) => p.id === id)?.description
              || (i === s.currentDescriberIndex && !revealing ? "말하는 중…" : "")}
          {/if}
        </span>
      </li>
    {/each}
  </ol>

  {#if myTurn}
    <p class="text-center font-bold text-primary fade-in">내 차례입니다 — 모두가 기다리고 있어요</p>
    <form bind:this={form} onsubmit={submit} class="flex gap-2 p-2 rounded-xl border pulse-border">
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:value={text} maxlength={DESCRIPTION_MAX} autofocus
             placeholder="제시어를 한 줄로 설명하세요"
             class="flex-1 min-w-0 px-4 py-3 bg-gray-700 rounded-lg outline-hidden focus:ring-2 focus:ring-primary" />
      <button type="submit" class="px-6 py-3 bg-primary rounded-lg font-bold">제출</button>
    </form>
  {:else if !revealing}
    <p class="text-center text-gray-400">{nicknameOf(currentId)}님의 차례입니다</p>
  {/if}
</div>
