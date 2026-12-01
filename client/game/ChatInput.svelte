<script lang="ts">
  /**
   * 채팅 입력 폼. 데스크톱 패널(Chat)과 모바일 하단 바(MobileChat)가 같이 쓴다.
   * "누가 말할 수 있는가"의 판단이 한 곳에만 있어야 두 화면이 어긋나지 않는다.
   */
  import { amSpectator, game, sendChat } from "../lib/connection.svelte.js";
  import { toast } from "../ui/toast.svelte.js";
  import { CHAT_MAX } from "../../shared/constants.js";
  import Send from "@lucide/svelte/icons/send";

  let { compact = false }: { compact?: boolean } = $props();

  let text = $state("");
  const isDefense = $derived(game.snapshot?.phase === "defense");
  const amDefendant = $derived(game.snapshot?.defendantId === game.mySessionId);
  const canSpeak = $derived(!amSpectator() && (!isDefense || amDefendant));
  // 안내는 **읽는 사람 기준**으로 쓴다. 피고에게 "피고만 발언할 수 있습니다"를 보이면
  // 입력할 수 있는데도 막힌 것처럼 읽힌다. 폰(360px)에서 한 줄에 들어가는 길이로 둔다
  // — placeholder는 줄을 바꾸지 못하고 그냥 잘린다 (체크리스트 K4).
  const reason = $derived(
    amSpectator() ? "관전 중에는 채팅할 수 없습니다"
    : isDefense ? (amDefendant ? "변론을 입력하세요" : "피고만 발언할 수 있습니다")
    : "메시지 입력…",
  );

  function submit(e: Event) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    // 너무 빠르면 입력을 지우지 않는다 — 잠시 뒤 다시 보낼 수 있게
    if (!sendChat(t)) { toast("메시지를 너무 빨리 보내고 있습니다", "error"); return; }
    text = "";
  }
</script>

<form onsubmit={submit} class="flex gap-2 {compact ? '' : 'p-3 border-t border-gray-700'}">
  <input bind:value={text} maxlength={CHAT_MAX} disabled={!canSpeak}
         placeholder={reason} enterkeyhint="send"
         class="flex-1 min-w-0 px-3 py-2 bg-gray-700 rounded-lg outline-hidden focus:ring-2 focus:ring-primary disabled:opacity-50" />
  <button type="submit" disabled={!canSpeak} aria-label="전송" title="전송"
          class="px-4 py-2 bg-primary rounded-lg font-semibold disabled:opacity-50 inline-flex items-center gap-1.5">
    <Send class="w-4 h-4" /><span class="sr-only sm:not-sr-only">전송</span>
  </button>
</form>
