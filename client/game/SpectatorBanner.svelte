<script lang="ts">
  import { amSpectator } from "../lib/connection.svelte.js";
  import Eye from "@lucide/svelte/icons/eye";
</script>

{#if amSpectator()}
  <!-- 폰에서는 설명이 한 줄에 들어가지 않는다. "관전 중"이 눌려 세로로 쪼개지지 않게 하고,
       설명은 문장 단위로 두 줄에 나눈다 (가운뎃점이 줄 끝에 혼자 남지 않게 폰에서는 뺀다). -->
  <div class="bg-secondary/25 border-b border-secondary px-4 py-2 sm:py-2.5 text-sm flex items-center justify-center gap-2">
    <Eye class="w-4 h-4 shrink-0" />
    <span class="font-semibold whitespace-nowrap shrink-0">관전 중</span>
    <span class="text-gray-300 ml-1 text-xs sm:text-sm">
      <span class="block sm:inline whitespace-nowrap">다음 라운드부터 참여합니다</span>
      <span class="hidden sm:inline">·</span>
      <span class="block sm:inline whitespace-nowrap">제시어는 보이지 않습니다</span>
    </span>
  </div>
{/if}
