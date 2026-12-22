/**
 * 악용 방지 (2026-11-22 코드 리뷰).
 *
 * 리뷰에서 재현한 것: 한 명이 보낸 채팅 500건이 52ms 만에 전부 반영됐다.
 * 방 생성과 비밀번호 시도에도 제한이 없었다.
 */
import { ColyseusTestServer, boot } from "@colyseus/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Server } from "@colyseus/core";
import { LiarRoom } from "./LiarRoom.js";
import { CHAT_RATE_MAX } from "../../shared/constants.js";
import { IpWindow, PASSWORD_FAIL_MAX, clientIp, roomCreations } from "../limits.js";
import { until, wait } from "../testing/wait.js";

/** 모든 접속이 같은 공인 IP에서 온 것처럼 보이는 방 (테스트 접속은 루프백이라 제한 밖이다) */
class OneIpRoom extends LiarRoom {
  protected override ipOf(): string | null { return "203.0.113.5"; }
}

let colyseus: ColyseusTestServer;

beforeAll(async () => {
  colyseus = await boot({
    initializeGameServer: (gs: Server) => {
      gs.define("liar", LiarRoom);
      gs.define("liar-one-ip", OneIpRoom);
    },
  } as any);
});
afterAll(async () => { await colyseus.shutdown(); });
beforeEach(async () => { await colyseus.cleanup(); roomCreations.reset(); });

describe("채팅 속도 제한", () => {
  it("★ 짧은 시간에 몰아 보내면 한도까지만 반영된다", async () => {
    const room: any = await colyseus.createRoom("liar", { nickname: "p1", roomName: "도배", isPublic: true });
    const a = await colyseus.connectTo(room, { nickname: "도배꾼" });
    const b = await colyseus.connectTo(room, { nickname: "보통사람" });

    for (let i = 0; i < 20; i++) a.send("chat", { text: `도배 ${i}` });
    b.send("chat", { text: "저는 한 번만" });
    await until(() => room.state.chat.some((m: any) => m.text === "저는 한 번만"), "다른 사람 채팅");
    await wait(100);

    const fromA = room.state.chat.filter((m: any) => m.senderId === a.sessionId);
    expect(fromA).toHaveLength(CHAT_RATE_MAX);
    expect(fromA.at(-1).text, "앞선 것부터 받는다").toBe(`도배 ${CHAT_RATE_MAX - 1}`);
    // 한 사람의 도배가 다른 사람의 발언을 막지 않는다
    expect(room.state.chat.some((m: any) => m.senderId === b.sessionId)).toBe(true);
  });

  it("사람이 낼 수 없는 속도의 메시지 폭주는 접속을 끊는다", async () => {
    const room: any = await colyseus.createRoom("liar", { nickname: "p1", roomName: "폭주", isPublic: true });
    const a = await colyseus.connectTo(room, { nickname: "폭주" });
    await colyseus.connectTo(room, { nickname: "남는사람" });
    const sid = a.sessionId;

    for (let i = 0; i < 200; i++) a.send("check-word", {});
    await until(() => !room.state.players.has(sid), "폭주한 접속 제거");
    // 유예를 주지 않는다 — 주면 폭주로 끊길 때마다 게임이 30초씩 멈춘다
    expect(room.state.isPaused).toBe(false);
    expect(room.state.players.size).toBe(1);
  });
});

describe("방 생성 제한", () => {
  it("★ 같은 IP가 짧은 시간에 방을 너무 많이 만들면 거절한다", async () => {
    for (let i = 0; i < roomCreations.max; i++) {
      const room = await colyseus.createRoom("liar-one-ip", { nickname: "p1", roomName: `방${i}`, isPublic: true });
      await colyseus.connectTo(room, { nickname: "p1" });
    }
    const extra = await colyseus.createRoom("liar-one-ip", { nickname: "p1", roomName: "초과", isPublic: true });
    await expect(colyseus.connectTo(extra, { nickname: "p1" })).rejects.toThrow(/너무 자주/);
  });

  it("이미 있는 방에 들어가는 것은 생성으로 세지 않는다", async () => {
    const room = await colyseus.createRoom("liar-one-ip", { nickname: "p1", roomName: "한 방", isPublic: true });
    for (let i = 1; i <= 10; i++) await colyseus.connectTo(room, { nickname: `p${i}` });
    expect((room as any).state.players.size).toBe(10);
  });
});

describe("비밀번호 시도 제한", () => {
  it("★ 여러 번 틀린 IP는 맞는 비밀번호도 잠시 받지 않는다", async () => {
    const room = await colyseus.createRoom("liar-one-ip", {
      nickname: "방장", roomName: "비밀", isPublic: false, password: "1234",
    });
    await colyseus.connectTo(room, { nickname: "방장", password: "1234" });

    for (let i = 0; i < PASSWORD_FAIL_MAX; i++) {
      await expect(colyseus.connectTo(room, { nickname: "침입자", password: `틀림${i}` }))
        .rejects.toThrow(/비밀번호가 틀렸습니다/);
    }
    await expect(colyseus.connectTo(room, { nickname: "침입자", password: "1234" }))
      .rejects.toThrow(/여러 번 틀렸습니다/);
    expect((room as any).state.players.size).toBe(1);
  });

  it("몇 번 틀린 뒤 맞히면 들어간다", async () => {
    const room = await colyseus.createRoom("liar-one-ip", {
      nickname: "방장", roomName: "비밀", isPublic: false, password: "1234",
    });
    await colyseus.connectTo(room, { nickname: "방장", password: "1234" });
    await expect(colyseus.connectTo(room, { nickname: "친구", password: "0000" })).rejects.toThrow();
    await colyseus.connectTo(room, { nickname: "친구", password: "1234" });
    expect((room as any).state.players.size).toBe(2);
  });
});

describe("IP 판별과 창", () => {
  it("창 안에서 한도까지만 허용하고, 창이 지나면 다시 허용한다", () => {
    const w = new IpWindow(2, 1_000);
    expect(w.take("1.2.3.4", 0)).toBe(true);
    expect(w.take("1.2.3.4", 10)).toBe(true);
    expect(w.take("1.2.3.4", 20)).toBe(false);
    expect(w.take("5.6.7.8", 20), "다른 IP는 별개다").toBe(true);
    expect(w.take("1.2.3.4", 1_001)).toBe(true);
  });

  it("IP를 모르면 제한하지 않는다", () => {
    const w = new IpWindow(1, 1_000);
    for (let i = 0; i < 5; i++) expect(w.take(null, i)).toBe(true);
    w.record(null);
    expect(w.full(null)).toBe(false);
  });

  it("sweep이 지난 기록을 지운다", () => {
    const w = new IpWindow(3, 1_000);
    w.take("1.2.3.4", 0); w.take("5.6.7.8", 900);
    w.sweep(1_500);
    expect(w.size).toBe(1);
  });

  it("★ 프록시 헤더의 마지막 주소를 쓰고, 사설·루프백 주소는 모르는 것으로 본다", () => {
    expect(clientIp({ ip: "203.0.113.5" })).toBe("203.0.113.5");
    expect(clientIp({ ip: "198.51.100.1, 203.0.113.5" })).toBe("203.0.113.5");
    expect(clientIp({ ip: "::ffff:203.0.113.5" })).toBe("203.0.113.5");
    // 프록시가 헤더를 붙이지 않으면 전원이 프록시의 사설 주소로 보인다 → 제한하지 않는다
    for (const ip of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "10.0.0.2", "172.18.0.3", "192.168.0.7"]) {
      expect(clientIp({ ip }), ip).toBeNull();
    }
    expect(clientIp(undefined)).toBeNull();
    expect(clientIp({})).toBeNull();
  });
});
