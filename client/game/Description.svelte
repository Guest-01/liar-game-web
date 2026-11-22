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

  <ol class="space-y-2">
    {#each s.descriptionOrder as id, i (id)}
      <li class="flex gap-3 items-start px-4 py-3 rounded-lg
                 {i === s.currentDescriberIndex ? 'bg-primary/20 pulse-border border' : 'bg-gray-800'}">
        <span class="text-gray-500 w-6 shrink-0">{i + 1}</span>
        <span class="font-semibold w-24 shrink-0 truncate">{nicknameOf(id)}</span>
        <span class="text-gray-300 flex-1 break-words">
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
