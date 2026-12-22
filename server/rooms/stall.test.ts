/**
 * 한 사람이 자리를 비워도 방 전체가 멈추지 않는다 (2026-11-22 코드 리뷰).
 *
 * 리뷰에서 재현한 것: 한 명이 "확인 완료"를 누르지 않으면 제시어 확인이 영원히
 * 멈췄다 — 시간 제한이 없고, 라운드 중에는 강퇴도 건너뛰기도 듣지 않았다.
 * 결과 화면과 점수판도 호스트가 자리를 비우면 같은 식으로 멈췄다.
 */
import { ColyseusTestServer, boot } from "@colyseus/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Server } from "@colyseus/core";
import { LiarRoom } from "./LiarRoom.js";
import { CLOSE_KICKED, WORD_CHECK_MS } from "../../shared/constants.js";
import { startMatch, until, wait } from "../testing/wait.js";

/** 호스트 무응답 판정을 0.3초로 줄인 방 */
class QuickIdleRoom extends LiarRoom {
  protected override graceSeconds = 1;
  protected override fxScale = 0;
  protected override hostIdleMs = 300;
}

let colyseus: ColyseusTestServer;

beforeAll(async () => {
  colyseus = await boot({
    initializeGameServer: (gs: Server) => { gs.define("liar", QuickIdleRoom); },
  } as any);
});
afterAll(async () => { await colyseus.shutdown(); });
beforeEach(async () => { await colyseus.cleanup(); });

async function roomN(n: number) {
  const room: any = await colyseus.createRoom("liar", { nickname: "p1", roomName: "멈춤", isPublic: true });
  const clients: any[] = [];
  for (let i = 1; i <= n; i++) clients.push(await colyseus.connectTo(room, { nickname: `p${i}` }));
  return { room, clients };
}

describe("제시어 확인 상한", () => {
  it("제시어 확인에 제한시간이 걸려 있다", async () => {
    const { room, clients } = await roomN(4);
    await startMatch(room, clients[0]);
    expect(room.state.phase).toBe("word-check");
    expect(room.state.phaseEndsAt).toBe(WORD_CHECK_MS);
    expect(room.timer.remainingMs()).toBeGreaterThan(WORD_CHECK_MS - 2_000);
  });

  it("★ 한 명이 끝까지 누르지 않아도 시간이 지나면 설명으로 넘어간다", async () => {
    const { room, clients } = await roomN(4);
    await startMatch(room, clients[0]);
    for (const c of clients.slice(0, 3)) c.send("check-word", {});
    await until(() => clients.slice(0, 3).every((c) => room.state.players.get(c.sessionId).hasCheckedWord), "3명 확인");
    expect(room.state.phase).toBe("word-check");

    room.onTimeout("word-check");          // 60초를 기다리는 대신 만료를 직접 일으킨다
    await until(() => room.state.phase === "description", "설명 시작");
    expect(room.state.descriptionAttempts).toBe(1);
    expect(room.state.descriptionOrder.length).toBe(4);
    // 누르지 않은 사람도 확인한 것으로 친다 (참가자 목록에 "확인 중"이 남지 않게)
    for (const p of room.state.players.values()) expect(p.hasCheckedWord).toBe(true);
  });

  it("전원이 확인하면 상한을 기다리지 않고 바로 넘어간다", async () => {
    const { room, clients } = await roomN(4);
    await startMatch(room, clients[0]);
    for (const c of clients) c.send("check-word", {});
    await until(() => room.state.phase === "description", "설명 시작");
  });
});

describe("호스트 무응답", () => {
  async function atRoundResult() {
    const r = await roomN(4);
    await startMatch(r.room, r.clients[0]);
    r.room.endRound("citizen", "liar-executed-wrong-guess");
    await until(() => r.room.state.phase === "round-result", "결과 화면");
    return r;
  }

  it("처음에는 호스트만 넘길 수 있다", async () => {
    const { room, clients } = await atRoundResult();
    expect(room.state.anyoneCanAdvance).toBe(false);
    clients[1].send("next-round", {});
    await wait(100);
    expect(room.state.phase).toBe("round-result");
  });

  it("★ 호스트가 넘기지 않으면 일정 시간 뒤 누구나 넘길 수 있다", async () => {
    const { room, clients } = await atRoundResult();
    await until(() => room.state.anyoneCanAdvance === true, "개방");
    expect(room.state.chat.at(-1).text).toContain("누구나 다음으로");

    clients[2].send("next-round", {});
    await until(() => room.state.phase === "scoreboard", "점수판");
    expect(room.state.anyoneCanAdvance, "다음 화면에서는 다시 호스트 차례다").toBe(false);
  });

  it("호스트가 제때 넘기면 열리지 않는다", async () => {
    const { room, clients } = await atRoundResult();
    clients[0].send("next-round", {});
    await until(() => room.state.phase === "scoreboard", "점수판");
    clients[0].send("next-round", {});
    await until(() => room.state.phase === "word-check", "다음 라운드");
    await wait(450);                       // 무응답 판정 시간이 지나도
    expect(room.state.anyoneCanAdvance, "라운드 중에는 열리지 않는다").toBe(false);
  });

  it("열려 있어도 관전자는 넘길 수 없다", async () => {
    const r = await roomN(4);
    r.room.state.maxPlayers = 5;
    await startMatch(r.room, r.clients[0]);
    const spectator = await colyseus.connectTo(r.room, { nickname: "관전자" });
    r.room.endRound("citizen", "liar-executed-wrong-guess");
    await until(() => r.room.state.anyoneCanAdvance === true, "개방");
    spectator.send("next-round", {});
    await wait(100);
    expect(r.room.state.phase).toBe("round-result");
  });
});

describe("강퇴", () => {
  it("★ 강퇴는 전용 코드로 닫히고 유예 없이 즉시 빠진다", async () => {
    const { room, clients } = await roomN(4);
    let closeCode = 0;
    clients[3].onLeave((code: number) => { closeCode = code; });
    const sid = clients[3].sessionId;

    clients[0].send("kick", { targetId: sid });
    await until(() => !room.state.players.has(sid), "강퇴 반영");
    await until(() => closeCode !== 0, "클라이언트 종료");

    expect(closeCode, "정상 퇴장(4000)과 구분된다").toBe(CLOSE_KICKED);
    expect(room.state.isPaused, "유예(일시정지)를 주지 않는다").toBe(false);
    expect(room.state.chat.at(-1).text).toContain("강퇴");
  });
});
