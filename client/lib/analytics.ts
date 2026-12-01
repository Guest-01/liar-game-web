/**
 * 방문 집계 (GoatCounter). 서버가 스크립트 태그를 실었을 때만 동작한다
 * (`GOATCOUNTER_CODE`, server/shell.ts). 태그가 없으면 — 개발·테스트·남이 받아 쓰는
 * 이미지 — 아무 일도 하지 않는다.
 *
 * **무엇을 보낼지는 이 파일이 전부 정한다.** 스크립트의 기본 동작에 맡기면
 *  - 주소 `/room/<방 ID>` — 방 ID는 초대 링크다
 *  - 페이지 제목 — 초대 링크로 들어오면 "<방 이름> - 라이어 게임"이다
 *  - `document.referrer` — 같은 사이트 안에서 넘어왔다면 여기에도 방 ID가 있다
 * 가 그대로 나간다. 그래서 경로·제목은 화면 종류로 고정하고, 유입 경로는 **밖에서
 * 들어온 첫 화면**에만 싣는다.
 */
import type { Route } from "../router.svelte.js";

type Hit = { path: string; title: string; referrer: string };

declare global {
  interface Window {
    goatcounter?: { count?: (vars: Hit) => void };
  }
}

/** 화면 종류별로 보내는 값. 방은 전부 `/room` 한 줄로 모인다. */
export function pageOf(route: Route): { path: string; title: string } {
  switch (route.name) {
    case "room": return { path: "/room", title: "게임 방 - 라이어 게임" };
    case "create": return { path: "/create", title: "방 만들기 - 라이어 게임" };
    default: return { path: "/", title: "라이어 게임" };
  }
}

/** 다른 사이트에서 넘어왔을 때만 그 주소. 같은 사이트·알 수 없음은 빈 문자열. */
function externalReferrer(): string {
  try {
    return document.referrer && new URL(document.referrer).origin !== location.origin ? document.referrer : "";
  } catch {
    return "";
  }
}

let lastPath: string | null = null;
let first = true;
const queue: Hit[] = [];

function flush(): void {
  const count = window.goatcounter?.count;
  if (!count) return;
  // 스크립트는 `this`가 아니라 전역 `goatcounter`를 본다 — 떼어서 불러도 된다
  for (const hit of queue.splice(0)) count(hit);
}

/** 화면이 바뀔 때마다 부른다. 같은 종류의 화면이 이어지면 한 번만 센다. */
export function trackPage(route: Route): void {
  const script = document.querySelector("script[data-goatcounter]");
  if (!script) return;

  const page = pageOf(route);
  if (page.path === lastPath) return;
  lastPath = page.path;
  queue.push({ ...page, referrer: first ? externalReferrer() : "" });
  first = false;

  // 보이지 않는 탭(백그라운드로 연 초대 링크)은 보일 때 센다 — 스크립트의 기본 동작과 같다
  if (document.visibilityState !== "visible") {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", onVisible);
      flush();
    };
    document.addEventListener("visibilitychange", onVisible);
    return;
  }
  // 스크립트는 async라 앱보다 늦게 올 수 있다. 아직이면 로드된 뒤에 보낸다.
  // 광고 차단기에 막히면 load가 오지 않고, 그대로 아무 일도 일어나지 않는다.
  if (window.goatcounter?.count) flush();
  else script.addEventListener("load", flush, { once: true });
}
