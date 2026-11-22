import type { RoomSnapshot } from "../../shared/snapshot.js";

/**
 * 지금 **나 한 사람만** 기다리는 일.
 *
 * 한줄 설명 차례·최후 변론·정답 맞추기는 나머지 전원이 내 입력을 기다리고 제한시간이
 * 짧다(15~30초). 다른 탭이나 다른 앱을 보다가 놓치면 빈 설명("...")이 자동으로
 * 나가고, 그 사람의 차례가 통째로 흐름을 끊는다. 그래서 이 세 경우만 따로 알린다 —
 * 지목·투표처럼 여럿이 함께 하는 단계까지 알리면 알림이 늘 켜져 있어 무뎌진다.
 */
export type UrgentAction = "describe" | "defend" | "guess";

export function myUrgentAction(s: RoomSnapshot | null, myId: string): UrgentAction | null {
  if (!s) return null;
  const me = s.players[myId];
  if (!me || me.isSpectator) return null;

  if (s.phase === "description" && s.descriptionOrder[s.currentDescriberIndex] === myId) return "describe";
  if (s.phase === "defense" && s.defendantId === myId) return "defend";
  if (s.phase === "liar-guess" && s.defendantId === myId) return "guess";
  return null;
}

/** 브라우저 탭 제목에 쓸 문구 */
export const URGENT_TITLE: Record<UrgentAction, string> = {
  describe: "● 내 차례 — 한줄 설명",
  defend: "● 내 차례 — 최후 변론",
  guess: "● 내 차례 — 정답 맞추기",
};
