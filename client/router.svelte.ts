// 경량 라우터. 경로가 3개뿐이라 라이브러리를 쓰지 않는다.
// URL은 절대 바꾸지 않는다: / · /create · /room/:id (이미 공유된 링크가 있다)

import { trackPage } from "./lib/analytics.js";

export type Route =
  | { name: "lobby" }
  | { name: "create" }
  | { name: "room"; roomId: string };

export function parse(pathname: string): Route {
  if (pathname === "/create") return { name: "create" };
  const m = /^\/room\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  if (m) return { name: "room", roomId: m[1]! };
  return { name: "lobby" };
}

export const route = $state<{ current: Route }>({ current: parse(location.pathname) });
// 방문 집계 — 첫 화면과, 아래에서 화면이 바뀌는 두 곳(navigate·popstate)
trackPage(route.current);

/** 지금 화면의 경로. 뒤로가기를 취소할 때 이 경로로 되돌린다. */
let currentPath = location.pathname;

/**
 * 뒤로가기·앞으로가기를 가로채는 가드. `false`를 돌려주면 이동을 취소한다.
 *
 * 방 화면은 사라질 때 정상 퇴장을 보내고 재접속 토큰도 버린다. 가드가 없으면
 * 모바일의 뒤로가기 제스처 한 번이 곧 이탈 확정이었다 — 4인 방이면 라운드가 무효가 된다.
 * `navigate()`는 가드를 거치지 않는다 (앱이 의도한 이동이다).
 */
let leaveGuard: (() => boolean) | null = null;
export function setLeaveGuard(guard: (() => boolean) | null): void {
  leaveGuard = guard;
}

export function navigate(path: string, replace = false): void {
  if (replace) history.replaceState({}, "", path);
  else history.pushState({}, "", path);
  currentPath = path;
  route.current = parse(path);
  trackPage(route.current);
}

addEventListener("popstate", () => {
  if (leaveGuard && !leaveGuard()) {
    // 브라우저는 이미 주소를 바꿨다. 원래 경로를 다시 쌓아 화면과 주소를 맞춘다.
    history.pushState({}, "", currentPath);
    return;
  }
  currentPath = location.pathname;
  route.current = parse(location.pathname);
  trackPage(route.current);
});
