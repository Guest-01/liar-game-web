<script lang="ts">
  import { toasts } from "./toast.svelte.js";
  import { fly } from "svelte/transition";

  const color = { info: "bg-gray-700", error: "bg-danger", success: "bg-success" };
</script>

<!--
  화면 맨 위 가운데(헤더 위)에 띄운다. 헤더 가운데는 비어 있고, 그 아래로 내리면 타이머를 덮는다. 오른쪽 아래에 두면 데스크톱에서는 채팅 전송
  버튼을, 모바일에서는 하단 고정 채팅 바를 가린다 — "너무 빨리 보내고 있습니다"가
  바로 그 입력창을 덮었다. 클릭은 통과시킨다.
-->
<div class="fixed top-2 inset-x-0 z-50 flex flex-col gap-2 items-center px-4 pointer-events-none">
  {#each toasts.items as t (t.id)}
    <div transition:fly={{ y: -20, duration: 200 }} role="status"
         class="px-5 py-3 rounded-lg text-white shadow-lg {color[t.kind]}">
      {t.text}
    </div>
  {/each}
</div>
