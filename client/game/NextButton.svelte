<script lang="ts">
  /**
   * 결과 화면·점수판·최종 결과의 "다음" 버튼.
   *
   * 넘기는 것은 호스트다 (자동 진행하지 않는다 — 쉬는 시간이 필요하다). 다만 호스트가
   * 자리를 비우면 방 전체가 멈추므로, 서버가 일정 시간 뒤 `anyoneCanAdvance`를 열면
   * 참가자 누구나 누를 수 있다. 관전자는 메시지를 보낼 수 없으므로 버튼을 주지 않는다.
   */
  import { amSpectator, game, isHost, send } from "../lib/connection.svelte.js";

  let {
    label, waiting, plain = false,
  }: {
    /** 버튼 문구 */
    label: string;
    /** 호스트를 기다리는 동안 보일 문구 */
    waiting: string;
    /** 강조하지 않는 버튼 (대기실로 돌아가기) */
    plain?: boolean;
  } = $props();

  const opened = $derived(!isHost() && !amSpectator() && (game.snapshot?.anyoneCanAdvance ?? false));
</script>

{#if isHost() || opened}
  {#if opened}
    <p class="text-sm text-warning mb-3">호스트가 응답이 없어 누구나 넘길 수 있습니다</p>
  {/if}
  <button onclick={() => send("next-round")}
          class="px-8 py-4 rounded-xl font-bold
                 {plain ? 'bg-gray-700 hover:bg-gray-600' : 'bg-gradient-to-r from-primary to-secondary'}">
    {label}
  </button>
{:else}
  <p class="text-gray-400">{waiting}</p>
{/if}
