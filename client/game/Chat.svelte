<script lang="ts">
  import { tick } from "svelte";
  import { game } from "../lib/connection.svelte.js";
  import ChatInput from "./ChatInput.svelte";

  let box = $state<HTMLDivElement | null>(null);
  const messages = $derived(game.snapshot?.chat ?? []);

  /** 맨 아래에서 이만큼 안쪽이면 "최신을 보고 있다"고 본다. */
  const NEAR_BOTTOM_PX = 80;

  // 처음 열릴 때(모바일 시트를 펼칠 때 포함)는 최신 메시지에서 시작한다.
  $effect(() => {
    if (box) box.scrollTop = box.scrollHeight;
  });

  // 새 메시지가 오면 최신으로 따라간다.
  //  - **마지막 메시지**가 바뀌었는지를 본다. 개수로 보면 기록 상한(CHAT_HISTORY)을 채운
  //    뒤에는 개수가 그대로라 더는 따라가지 않는다.
  //  - 지난 대화를 읽으려고 위로 올려 둔 동안에는 끌어내리지 않는다. 내가 보낸 메시지는
  //    어디에 있든 따라간다.
  //  - "아래에 있었는가"는 DOM이 바뀌기 전에 재야 한다 (바뀐 뒤에는 새 메시지만큼 멀어진다).
  let lastId: unknown;
  $effect.pre(() => {
    const last = messages.at(-1);
    if (!last || last.id === lastId) return;
    lastId = last.id;
    if (!box) return;
    const wasNearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_BOTTOM_PX;
    if (wasNearBottom || last.senderId === game.mySessionId) {
      void tick().then(() => { if (box) box.scrollTop = box.scrollHeight; });
    }
  });
</script>

<div class="bg-gray-800 rounded-xl flex flex-col h-full min-h-0">
  <div bind:this={box} class="flex-1 overflow-y-auto overscroll-contain p-4 space-y-2 min-h-0">
    {#each messages as m (m.id)}
      {#if m.senderId === ""}
        <p class="text-xs text-gray-500 text-center italic">{m.text}</p>
      {:else}
        <p class="text-sm break-words">
          <span class="font-semibold" class:text-primary={m.senderId === game.mySessionId}>{m.nickname}</span>
          <span class="text-gray-300">{m.text}</span>
        </p>
      {/if}
    {/each}
  </div>
  <ChatInput />
</div>
