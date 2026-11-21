export type Toast = { id: number; text: string; kind: "info" | "error" | "success" };

let seq = 0;
export const toasts = $state<{ items: Toast[] }>({ items: [] });

export function toast(text: string, kind: Toast["kind"] = "info"): void {
  // 같은 안내가 떠 있는 동안에는 또 쌓지 않는다 (채팅을 연달아 막을 때 여러 줄로 겹쳤다)
  if (toasts.items.some((x) => x.text === text && x.kind === kind)) return;
  const t = { id: ++seq, text, kind };
  toasts.items.push(t);
  setTimeout(() => {
    const i = toasts.items.findIndex((x) => x.id === t.id);
    if (i >= 0) toasts.items.splice(i, 1);
  }, 3000);
}
