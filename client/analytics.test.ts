/**
 * 방문 집계 — **무엇이 밖으로 나가는가.**
 *
 * 방 ID는 초대 링크이고 방 이름은 사용자가 지은 것이다. 둘 다 집계 서비스로 나가면
 * 안 된다. 스크립트의 기본 동작은 주소와 페이지 제목을 그대로 보내므로, 우리가 넘기는
 * 값만 나가는지를 여기서 본다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Route } from "./router.svelte.js";

type Hit = { path: string; title: string; referrer: string };
const ROOM: Route = { name: "room", roomId: "AbC-123" };

let hits: Hit[];
let script: HTMLScriptElement | null;

/** 서버가 실어 준 스크립트 태그를 흉내 낸다 (실제 스크립트는 받지 않는다) */
function addScriptTag(): HTMLScriptElement {
  script = document.createElement("script");
  script.setAttribute("data-goatcounter", "https://example.goatcounter.com/count");
  script.type = "text/plain";            // happy-dom이 실행하려 들지 않게
  document.head.appendChild(script);
  return script;
}
const loadScript = () => { window.goatcounter = { count: (h: Hit) => { hits.push(h); } }; };
const setReferrer = (value: string) => Object.defineProperty(document, "referrer", { value, configurable: true });

beforeEach(() => {
  vi.resetModules();                     // 모듈이 "마지막으로 센 화면"을 기억한다
  hits = [];
  script = null;
  delete window.goatcounter;
  setReferrer("");
  history.replaceState({}, "", "/");
});
afterEach(() => { script?.remove(); document.title = ""; });

describe("방문 집계", () => {
  it("스크립트 태그가 없으면 아무것도 하지 않는다 (개발·테스트·코드 미설정)", async () => {
    loadScript();
    const { trackPage } = await import("./lib/analytics.js");
    trackPage(ROOM);
    trackPage({ name: "lobby" });
    expect(hits).toEqual([]);
  });

  it("★ 방 ID와 방 이름은 나가지 않는다", async () => {
    addScriptTag(); loadScript();
    history.replaceState({}, "", "/room/AbC-123");
    document.title = "우리끼리비밀방 - 라이어 게임";      // 초대 링크로 들어오면 제목이 방 이름이다
    setReferrer(`${location.origin}/room/AbC-123`);        // 같은 사이트에서 넘어온 경우
    const { trackPage } = await import("./lib/analytics.js");

    trackPage(ROOM);
    expect(hits).toEqual([{ path: "/room", title: "게임 방 - 라이어 게임", referrer: "" }]);
    const sent = JSON.stringify(hits);
    expect(sent).not.toContain("AbC-123");
    expect(sent).not.toContain("우리끼리비밀방");
  });

  it("화면 종류별로 고정된 경로를 보낸다", async () => {
    addScriptTag(); loadScript();
    const { pageOf, trackPage } = await import("./lib/analytics.js");
    expect(pageOf({ name: "lobby" }).path).toBe("/");
    expect(pageOf({ name: "create" }).path).toBe("/create");
    expect(pageOf(ROOM).path).toBe("/room");

    trackPage({ name: "lobby" });
    trackPage({ name: "create" });
    trackPage(ROOM);
    trackPage({ name: "room", roomId: "other-room" });   // 같은 종류가 이어지면 한 번만
    trackPage({ name: "lobby" });
    expect(hits.map((h) => h.path)).toEqual(["/", "/create", "/room", "/"]);
  });

  it("유입 경로는 밖에서 들어온 첫 화면에만 싣는다", async () => {
    addScriptTag(); loadScript();
    setReferrer("https://search.example/?q=liar");
    const { trackPage } = await import("./lib/analytics.js");
    trackPage({ name: "lobby" });
    trackPage({ name: "create" });
    expect(hits.map((h) => h.referrer)).toEqual(["https://search.example/?q=liar", ""]);
  });

  it("스크립트가 앱보다 늦게 와도 그동안의 화면을 순서대로 센다", async () => {
    const tag = addScriptTag();                           // 태그는 있지만 아직 로드 전
    const { trackPage } = await import("./lib/analytics.js");
    trackPage({ name: "lobby" });
    trackPage(ROOM);
    expect(hits).toEqual([]);

    loadScript();
    tag.dispatchEvent(new Event("load"));
    expect(hits.map((h) => h.path)).toEqual(["/", "/room"]);
  });

  it("스크립트가 끝내 오지 않아도(광고 차단) 오류 없이 넘어간다", async () => {
    addScriptTag();
    const { trackPage } = await import("./lib/analytics.js");
    expect(() => { trackPage({ name: "lobby" }); trackPage(ROOM); }).not.toThrow();
  });

  it("라우터가 첫 화면과 화면 전환을 센다", async () => {
    addScriptTag(); loadScript();
    const { navigate } = await import("./router.svelte.js");   // 불러오는 순간 첫 화면을 센다
    navigate("/create");
    navigate("/room/AbC-123");
    navigate("/", true);
    expect(hits.map((h) => h.path)).toEqual(["/", "/create", "/room", "/"]);
    expect(JSON.stringify(hits)).not.toContain("AbC-123");
  });
});
