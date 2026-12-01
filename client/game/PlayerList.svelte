<script lang="ts">
  import { game, isHost, playerList, send, spectatorList } from "../lib/connection.svelte.js";
  import Users from "@lucide/svelte/icons/users";
  import Crown from "@lucide/svelte/icons/crown";
  import Eye from "@lucide/svelte/icons/eye";
  import WifiOff from "@lucide/svelte/icons/wifi-off";
  import Check from "@lucide/svelte/icons/check";
  import UserX from "@lucide/svelte/icons/user-x";
  import Hourglass from "@lucide/svelte/icons/hourglass";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import type { PlayerSnapshot } from "../../shared/snapshot.js";

  /**
   * 처음에 펼쳐 둘지. 폰에서 게임 중에는 접어 둔다 (Room이 정한다) — 본문 아래에 긴 목록이
   * 붙어 화면이 길어지고, 기다리는 사람은 각 단계 화면이 이미 이름으로 보여준다.
   * 사용자가 한 번 눌러 바꾸면 그 선택을 따른다.
   */
  let { defaultOpen = true }: { defaultOpen?: boolean } = $props();
  let chosen = $state<boolean | null>(null);
  const open = $derived(chosen ?? defaultOpen);

  const inRound = $derived(game.snapshot?.phase !== "waiting");
  // 라운드 중에는 관전자만 강퇴할 수 있다 (서버도 같은 규칙을 강제한다)
  const canKickPlayer = $derived(isHost() && !inRound);
  const canKickSpectator = $derived(isHost());

  /**
   * "전원 완료"를 기다리는 단계에서 누가 끝냈고 누구를 기다리는지.
   * 인원수만 보여주면 누가 멈춰 있는지 알 수 없다. 전부 이미 공개된 필드다
   * (확인 여부·지목 여부·투표 여부 — 지목 대상과 찬반은 여기서 드러나지 않는다).
   */
  type Status = { done: boolean; label: string } | null;
  function statusOf(p: PlayerSnapshot): Status {
    const s = game.snapshot;
    switch (s?.phase) {
      case "word-check":
        return p.hasCheckedWord ? { done: true, label: "확인" } : { done: false, label: "확인 중" };
      case "discussion":
        return p.nominatedId ? { done: true, label: "지목 완료" } : { done: false, label: "고민 중" };
      case "final-vote":
        if (p.id === s.defendantId) return null;             // 피고는 투표하지 않는다
        return p.hasFinalVoted ? { done: true, label: "투표 완료" } : { done: false, label: "투표 중" };
      default:
        return null;
    }
  }

  // 접힌 상태의 한 줄 요약: 아직 기다리는 인원, 접속이 끊긴 인원, 관전자 수
  const pending = $derived.by(() => {
    const waiting = playerList().filter((p) => p.isConnected && statusOf(p)?.done === false);
    return waiting.length > 0 ? { count: waiting.length, label: statusOf(waiting[0]!)!.label } : null;
  });
  const offline = $derived(playerList().filter((p) => !p.isConnected).length);
</script>

<div class="bg-gray-800 rounded-xl p-4">
  <h3 class="font-semibold">
    <button onclick={() => (chosen = !open)} aria-expanded={open}
            class="w-full -my-2 py-2 flex items-center gap-2 text-left">
      <Users class="w-4 h-4 text-gray-400 shrink-0" />
      <span class="shrink-0">참가자 <span class="tabular-nums text-gray-400 font-normal">({playerList().length}/{game.snapshot?.maxPlayers ?? 0})</span></span>
      <span class="flex-1 min-w-0 truncate text-right text-xs font-normal text-gray-400">
        {#if !open}
          {#if offline > 0}<span class="text-warning">접속 끊김 {offline}명</span>{/if}
          {#if offline > 0 && pending}<span> · </span>{/if}
          {#if pending}<span>{pending.label} {pending.count}명</span>{/if}
          {#if spectatorList().length > 0}<span>{offline > 0 || pending ? " · " : ""}관전 {spectatorList().length}명</span>{/if}
        {/if}
      </span>
      <ChevronDown class="w-4 h-4 text-gray-500 shrink-0 transition-transform {open ? 'rotate-180' : ''}" />
    </button>
  </h3>
  {#if open}
  <ul class="space-y-2 mt-3">
    {#each playerList() as p (p.id)}
      {@const status = statusOf(p)}
      <li class="flex items-center gap-2 px-3 py-2 rounded-lg bg-gray-700/50"
          class:opacity-50={!p.isConnected}>
        <span class="flex-1 truncate inline-flex items-center gap-1.5">
          {p.nickname}
          {#if p.isHost}<Crown class="w-4 h-4 text-accent shrink-0" aria-label="호스트" />{/if}
          {#if p.id === game.mySessionId}<span class="text-xs text-primary">(나)</span>{/if}
        </span>
        {#if !p.isConnected}
          <span class="text-xs text-warning inline-flex items-center gap-1"><WifiOff class="w-3.5 h-3.5" />접속 끊김</span>
        {:else if status?.done}
          <span class="text-xs text-success inline-flex items-center gap-1"><Check class="w-3.5 h-3.5" />{status.label}</span>
        {:else if status}
          <span class="text-xs text-gray-400 inline-flex items-center gap-1"><Hourglass class="w-3.5 h-3.5" />{status.label}</span>
        {/if}
        {#if canKickPlayer && p.id !== game.mySessionId}
          <button onclick={() => send("kick", { targetId: p.id })} title="강퇴"
                  class="text-xs text-danger hover:underline inline-flex items-center gap-1">
            <UserX class="w-3.5 h-3.5" />강퇴
          </button>
        {/if}
      </li>
    {/each}
  </ul>

  {#if spectatorList().length > 0}
    <div class="mt-4 pt-3 border-t border-gray-700">
      <h3 class="font-semibold text-sm text-gray-400 mb-2 flex items-center gap-2">
        <Eye class="w-4 h-4" />관전자 <span class="tabular-nums font-normal">({spectatorList().length})</span>
      </h3>
      <ul class="space-y-1.5">
        {#each spectatorList() as p (p.id)}
          <li class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-700/30 text-sm">
            <span class="flex-1 truncate text-gray-300">
              {p.nickname}
              {#if p.id === game.mySessionId}<span class="text-xs text-secondary">(나)</span>{/if}
            </span>
            {#if canKickSpectator && p.id !== game.mySessionId}
              <button onclick={() => send("kick", { targetId: p.id })} title="강퇴"
                      class="text-xs text-danger hover:underline inline-flex items-center gap-1">
                <UserX class="w-3.5 h-3.5" />강퇴
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {/if}
  {/if}
</div>
