/**
 * 1.5계층 — happy-dom + **실제 Colyseus 서버**.
 *
 * 브라우저 없이 클라이언트 연결 계층(connection.svelte.ts)과 Svelte 반응성이
 * 진짜 WebSocket 위에서 동작하는지 본다. Node 22에 전역 WebSocket이 있어
 * SDK가 그대로 붙는다.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import { createServer } from "node:http";
import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { LiarRoom } from "../server/rooms/LiarRoom.js";
import { createRoom, game, joinRoom, leave, setEndpoint } from "./lib/connection.svelte.js";
import PlayerList from "./game/PlayerList.svelte";
import Room from "./routes/Room.svelte";

const PORT = 2599;
let gameServer: Server;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  const httpServer = createServer();
  gameServer = new Server({ transport: new WebSocketTransport({ server: httpServer }) });
  gameServer.define("liar", LiarRoom);
  await gameServer.listen(PORT);
  setEndpoint(`ws://localhost:${PORT}`);
});
afterAll(async () => { await leave().catch(() => {}); await gameServer.gracefullyShutdown(false); });

function render(C: any) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = mount(C, { target: host });
  flushSync();
  return { host, app, html: () => { flushSync(); return host.innerHTML; }, stop: () => { unmount(app); host.remove(); } };
}

describe("실 서버 + Svelte 반응성", () => {
  it("방을 만들면 스냅샷이 채워지고 화면에 반영된다", async () => {
    const roomId = await createRoom({
      nickname: "앨리스", roomName: "통합", isPublic: true,
    });
    expect(roomId).toMatch(/^[A-Za-z0-9_-]+$/);
    await wait(400);

    expect(game.snapshot).not.toBeNull();
    expect(game.snapshot!.name).toBe("통합");
    expect(game.mySessionId).toBeTruthy();

    const view = render(PlayerList);
    expect(view.html()).toContain("앨리스");
    view.stop();
  });

  it("★ 다른 참가자가 들어오면 화면이 스스로 갱신된다", async () => {
    const view = render(PlayerList);
    expect(view.html()).not.toContain("보라매");

    // 두 번째 참가자를 서버에 직접 붙인다 (다른 탭을 흉내낸다)
    const { Client } = await import("@colyseus/sdk");
    const other = await new Client(`ws://localhost:${PORT}`)
      .joinById(game.room!.roomId, { nickname: "보라매" });
    await wait(500);

    // Colyseus 패치 → toJSON 스냅샷 → Svelte $state → DOM 까지 이어진다
    expect(view.html()).toContain("보라매");
    await other.leave();
    view.stop();
  });

  it("서버가 거부하면 오류가 상태에 담긴다", async () => {
    await expect(joinRoom("NOPE_NOT_A_ROOM", "누군가")).rejects.toThrow();
    expect(game.error).toBeTruthy();
  });

  /**
   * 회귀: 방을 만들면 Create.svelte가 이미 연결을 맺어둔 상태에서
   * `/room/:id` 로 이동하고, Room.svelte의 $effect가 joinRoom을 부른다.
   * 가드가 없으면 방금 저장한 토큰으로 **자기 자신에게 재접속**해 버려서
   * 서버가 기존 소켓을 끊고("접속이 끊겼습니다") 새로 붙인다("돌아왔습니다").
   *
   * Playwright 스모크가 실제로 잡아낸 결함이다. 컴포넌트를 개별 마운트하는
   * 테스트로는 화면 전환이 없어 재현되지 않는다.
   */
  it("★ 방을 만든 직후 같은 방으로 재진입해도 재접속이 일어나지 않는다", async () => {
    await leave();
    const roomId = await createRoom({
      nickname: "회귀", roomName: "회귀방", isPublic: true,
    });
    await wait(400);
    const sid = game.mySessionId;
    const chatBefore = game.snapshot!.chat.length;

    // Room.svelte의 $effect가 하는 일 그대로
    await joinRoom(roomId, "회귀");
    await wait(400);

    expect(game.mySessionId, "세션이 유지된다").toBe(sid);
    expect(
      game.snapshot!.chat.length,
      "끊김/복귀 시스템 메시지가 생기지 않는다",
    ).toBe(chatBefore);
  });

  /**
   * 회귀: 위 가드를 `game.room`(= $state)으로 읽으면 Room.svelte의 $effect가
   * 그것을 의존성으로 추적한다. attach()가 값을 쓰는 순간 effect가 무효화되고
   * cleanup의 leave()가 돌아 join → leave → join 이 무한히 반복된다.
   * 화면이 계속 재생성되어 입력이 먹지 않는다.
   *
   * 그래서 진짜 화면을 마운트해서 본다. 개별 컴포넌트만 렌더하면 $effect가
   * 없어서 재현되지 않는다.
   */
  it("★ 방 화면을 띄워도 join↔leave 루프에 빠지지 않는다", async () => {
    await leave();

    // **남이 만든 방에 들어가는** 경로여야 한다. 내가 만든 방이면 가드가 즉시
    // 참이라 game.room이 바뀌지 않아 루프가 재현되지 않는다.
    const { Client } = await import("@colyseus/sdk");
    const owner = await new Client(`ws://localhost:${PORT}`)
      .create("liar", { nickname: "주인", roomName: "루프방", isPublic: true });

    localStorage.setItem("nickname", "루프");
    // 방 화면은 참가 전에 /api/rooms/:id 로 방 요약을, 대기실(Waiting.svelte)은
    // /api/categories 를 부른다. 이 테스트에는 HTTP 서버가 없어서 그대로 두면
    // happy-dom 기본 주소(localhost:3000)로 나가 ECONNREFUSED 로그를 남긴다.
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) =>
      String(input).includes("/api/rooms/")
        ? Response.json({ room: { roomId: owner.roomId, name: "루프방", isPublic: true,
            playerCount: 1, maxPlayers: 10, gameMode: "normal", category: "랜덤",
            inProgress: false, canSpectate: false } })
        : Response.json({ categories: [] }));
    const host = document.createElement("div");
    document.body.appendChild(host);
    const app = mount(Room, { target: host, props: { roomId: owner.roomId } });
    flushSync();
    await wait(1500);          // 루프가 있다면 이 사이에 몇 번이고 돈다

    expect(game.room, "연결이 유지된다").not.toBeNull();
    // 루프가 돌면 입장/퇴장 시스템 메시지가 계속 쌓인다 (정상은 주인 + 나 = 2줄)
    expect(
      game.snapshot!.chat.length,
      "재입장이 반복되지 않는다",
    ).toBeLessThanOrEqual(2);

    unmount(app);
    host.remove();
    vi.unstubAllGlobals();
    await owner.leave();
  });
});

/**
 * 탭 전환·유휴 복귀·와이파이 전환에서 소켓이 떨어졌을 때.
 *
 * SDK는 비정상 끊김을 잡아 스스로 다시 붙는다(최대 15회). 앱은 그 과정을
 * `game.connection`으로 드러내야 한다 — 아니면 사용자는 얼어붙은 화면만 본다.
 * 재시도가 소진되면(`lost`) 저장된 토큰으로 앱이 직접 복귀한다.
 */
describe("소켓 끊김과 복구", () => {
  const rawClose = (code: number) =>
    (game.room as unknown as { connection: { close(code: number): void } }).connection.close(code);

  it("★ SDK 자동 재접속 동안 reconnecting 이었다가 connected 로 돌아온다", async () => {
    await leave();
    await createRoom({ nickname: "복구", roomName: "복구방", isPublic: true });
    await wait(300);
    const sid = game.mySessionId;
    // SDK는 방이 5초 이상 살아 있어야 자동 재접속을 시도한다 (체크리스트 G6). 테스트에서는 끈다.
    (game.room as unknown as { reconnection: { minUptime: number } }).reconnection.minUptime = 0;

    rawClose(4010);                    // MAY_TRY_RECONNECT — SDK의 offline 리스너가 쓰는 코드
    await wait(50);
    expect(game.connection).toBe("reconnecting");

    await wait(1500);                  // 첫 재시도는 200ms 뒤
    expect(game.connection).toBe("connected");
    expect(game.mySessionId, "같은 세션으로 돌아온다").toBe(sid);
    expect(game.room).not.toBeNull();
    expect(game.snapshot!.players[sid]!.isConnected).toBe(true);
  });

  it("★ 재시도가 소진되면 lost 가 되고, joinRoom 이 토큰으로 같은 자리에 복귀한다", async () => {
    await leave();
    const roomId = await createRoom({ nickname: "복귀", roomName: "복귀방", isPublic: true });
    await wait(300);
    const sid = game.mySessionId;

    rawClose(4001);                    // SDK가 재시도하지 않는 코드 → 즉시 onLeave
    await wait(200);
    expect(game.connection).toBe("lost");
    expect(game.room).toBeNull();
    expect(game.snapshot, "마지막 상태는 문맥을 위해 남는다").not.toBeNull();

    await joinRoom(roomId, "복귀");   // Room.svelte의 retry()가 하는 일
    await wait(300);
    expect(game.connection).toBe("connected");
    expect(game.mySessionId, "새 참가가 아니라 재접속이다").toBe(sid);
  });
});

/**
 * 초대 링크는 로비를 거치지 않는다. 로비가 하던 일(닉네임·비밀번호 묻기)을
 * 방 화면이 참가 **전에** 해야 한다. 예전에는 비공개 방 링크로 들어오면
 * 비밀번호 없이 참가를 시도해 "비밀번호가 틀렸습니다"와 함께 로비로 튕겼다.
 */
describe("초대 링크로 들어오기", () => {
  const summary = (roomId: string, isPublic: boolean) => ({
    room: { roomId, name: "초대방", isPublic, playerCount: 1, maxPlayers: 10,
            gameMode: "normal", category: "랜덤", inProgress: false, canSpectate: false },
  });
  const fill = (el: Element | null, value: string) => {
    const input = el as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const submit = (host: HTMLElement) =>
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

  async function openLink(roomId: string, isPublic: boolean) {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) =>
      Response.json(String(input).includes("/api/rooms/") ? summary(roomId, isPublic) : { categories: [] }));
    const host = document.createElement("div");
    document.body.appendChild(host);
    const app = mount(Room, { target: host, props: { roomId } });
    await wait(300);
    flushSync();
    return {
      host,
      async close() { unmount(app); host.remove(); vi.unstubAllGlobals(); await leave().catch(() => {}); },
    };
  }

  it("★ 비공개 방은 참가 전에 비밀번호를 묻고, 틀리면 그 자리에서 알려준다", async () => {
    await leave();
    const { Client } = await import("@colyseus/sdk");
    const owner = await new Client(`ws://localhost:${PORT}`)
      .create("liar", { nickname: "주인", roomName: "초대방", isPublic: false, password: "1234" });
    localStorage.setItem("nickname", "초대손님");

    const page = await openLink(owner.roomId, false);
    expect(page.host.querySelector('input[type="password"]'), "비밀번호를 묻는다").not.toBeNull();
    expect(game.room, "묻기 전에는 참가하지 않는다").toBeNull();

    fill(page.host.querySelector('input[type="password"]'), "0000");
    submit(page.host);
    await wait(500);
    flushSync();
    expect(page.host.innerHTML, "로비로 튕기지 않고 사유를 보인다").toContain("비밀번호가 틀렸습니다");
    expect(game.room).toBeNull();

    fill(page.host.querySelector('input[type="password"]'), "1234");
    submit(page.host);
    await wait(500);
    expect(game.room, "맞는 비밀번호로 들어간다").not.toBeNull();
    expect(game.snapshot!.players[game.mySessionId]!.nickname).toBe("초대손님");

    await page.close();
    await owner.leave();
  });

  it("처음 온 사람에게는 닉네임부터 묻는다", async () => {
    await leave();
    const { Client } = await import("@colyseus/sdk");
    const owner = await new Client(`ws://localhost:${PORT}`)
      .create("liar", { nickname: "주인", roomName: "초대방", isPublic: true });
    localStorage.removeItem("nickname");

    const page = await openLink(owner.roomId, true);
    expect(game.room, "닉네임을 정하기 전에는 참가하지 않는다").toBeNull();
    expect(page.host.querySelector('input[type="password"]'), "공개 방은 비밀번호를 묻지 않는다").toBeNull();

    fill(page.host.querySelector("input"), "새손님");
    submit(page.host);
    await wait(500);
    expect(game.room).not.toBeNull();
    expect(game.snapshot!.players[game.mySessionId]!.nickname).toBe("새손님");
    expect(localStorage.getItem("nickname"), "정한 닉네임은 다음에도 쓴다").toBe("새손님");

    await page.close();
    await owner.leave();
  });
});

/**
 * 강퇴. 예전에는 정상 퇴장 코드(4000)로 닫아서, 강퇴당한 사람은 연결 상태가 "정상"인
 * 채로 옛 화면이 그대로 남았다 — 안내도 없이 살아 있는 것처럼 보이는 멈춘 화면.
 */
describe("강퇴당했을 때", () => {
  it("★ 안내를 띄우고 로비로 보낸다", async () => {
    await leave();
    const { Client } = await import("@colyseus/sdk");
    const { route, navigate } = await import("./router.svelte.js");
    const { toasts } = await import("./ui/toast.svelte.js");
    const owner = await new Client(`ws://localhost:${PORT}`)
      .create("liar", { nickname: "주인", roomName: "강퇴방", isPublic: true });
    localStorage.setItem("nickname", "손님");
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) =>
      String(input).includes("/api/rooms/")
        ? Response.json({ room: { roomId: owner.roomId, name: "강퇴방", isPublic: true, playerCount: 1,
            maxPlayers: 10, gameMode: "normal", category: "랜덤", inProgress: false, canSpectate: false } })
        : Response.json({ categories: [] }));

    navigate(`/room/${owner.roomId}`);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const app = mount(Room, { target: host, props: { roomId: owner.roomId } });
    await wait(500);
    flushSync();
    expect(game.room, "입장했다").not.toBeNull();

    owner.send("kick", { targetId: game.mySessionId });
    await wait(500);
    flushSync();

    expect(game.snapshot, "옛 화면을 남기지 않는다").toBeNull();
    expect(route.current.name, "로비로 보낸다").toBe("lobby");
    expect(toasts.items.some((t) => t.text.includes("내보냈습니다"))).toBe(true);
    expect(game.kicked, "한 번 알린 뒤 내린다").toBe(false);

    unmount(app); host.remove(); vi.unstubAllGlobals();
    await owner.leave();
  });
});
