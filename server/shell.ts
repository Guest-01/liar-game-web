import { readFileSync } from "node:fs";

/**
 * 경로별 OG 메타 태그를 주입한 HTML 셸을 만든다.
 *
 * `/room/:id`는 robots.txt로 색인에서 제외하지만, **카카오톡 등에서 링크를
 * 공유할 때 미리보기가 나와야 하므로 OG 태그 자체는 필요하다.**
 * 초대 링크는 방 이름을 싣는다 — 모든 방이 같은 미리보기면 어느 방인지 모른다.
 */
const DEFAULT_DESC = "누가 라이어인지 찾아내는 실시간 온라인 추리 게임";

/** 링크 미리보기 카드 이미지. 1200×630 (카카오톡·슬랙·X 공통 권장 비율) */
export const OG_IMAGE = { path: "/og.png", width: 1200, height: 630 };

type Meta = { title: string; description: string; path: string };
export type ShellContext = { roomName?: string };

export function metaFor(path: string, ctx: ShellContext = {}): Meta {
  if (path === "/create") {
    return { title: "방 만들기 - 라이어 게임", description: "새로운 게임 방을 만들고 친구들을 초대하세요.", path };
  }
  if (path.startsWith("/room/")) {
    if (ctx.roomName) {
      return {
        title: `${ctx.roomName} - 라이어 게임`,
        description: `"${ctx.roomName}" 방에 초대합니다. 지금 참가해서 라이어를 찾아보세요!`,
        path,
      };
    }
    return { title: "게임 방 - 라이어 게임", description: "지금 참가해서 라이어를 찾아보세요!", path };
  }
  return { title: "라이어 게임", description: DEFAULT_DESC, path: "/" };
}

// 방 이름은 사용자 입력이다. 속성값 안에 들어가므로 반드시 이스케이프한다.
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function renderHead(path: string, baseUrl: string, ctx: ShellContext = {}): string {
  const m = metaFor(path, ctx);
  const url = baseUrl + m.path;
  return [
    `<title>${esc(m.title)}</title>`,
    `<meta name="description" content="${esc(m.description)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${esc(m.title)}">`,
    `<meta property="og:description" content="${esc(m.description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:locale" content="ko_KR">`,
    `<meta property="og:site_name" content="라이어 게임">`,
    // 카카오톡·슬랙 등의 링크 미리보기 카드. 크기를 밝혀야 첫 공유부터 큰 카드로 나온다.
    `<meta property="og:image" content="${esc(baseUrl + OG_IMAGE.path)}">`,
    `<meta property="og:image:width" content="${OG_IMAGE.width}">`,
    `<meta property="og:image:height" content="${OG_IMAGE.height}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ].join("\n  ");
}

/**
 * 방문 집계 (GoatCounter). `GOATCOUNTER_CODE`가 있을 때만 스크립트 태그를 싣는다.
 *
 * - **버전을 고정하고 무결성 해시를 건다.** 외부 스크립트는 페이지 안의 모든 것(내
 *   제시어 포함)을 읽을 수 있다. `count.js`는 내용이 바뀔 수 있지만 `count.v5.js`는
 *   바뀌지 않고, 해시가 다르면 브라우저가 실행하지 않는다. 버전을 올릴 때는 파일을 받아
 *   해시를 직접 계산한다: `openssl dgst -sha384 -binary count.vN.js | openssl base64 -A`
 * - **`no_onload`** — 스크립트가 스스로 세지 않는다. 기본 동작은 주소(`/room/<방 ID>`)와
 *   페이지 제목(방 이름)을 그대로 보낸다. 무엇을 보낼지는 `client/lib/analytics.ts`가 정한다.
 * - 인라인 스크립트를 쓰지 않는다 (설정은 속성으로). 나중에 CSP를 걸어도 그대로 돈다.
 */
export const ANALYTICS_SCRIPT = {
  src: "https://gc.zgo.at/count.v5.js",
  integrity: "sha384-atnOLvQb9t+jTSipvd75X2yginT4PjVbqDdlJAmxMm+wYElFmeR6EmLP5bYeoRVQ",
};

/** GoatCounter 사이트 코드로 쓸 수 있는 값인가. HTML 속성과 호스트 이름에 그대로 들어간다. */
export function isAnalyticsCode(code: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(code);
}

export function analyticsTag(code: string | undefined): string {
  if (!code || !isAnalyticsCode(code)) return "";
  return `<script data-goatcounter="https://${code}.goatcounter.com/count" `
    + `data-goatcounter-settings='{"no_onload":true}' async src="${ANALYTICS_SCRIPT.src}" `
    + `crossorigin="anonymous" integrity="${ANALYTICS_SCRIPT.integrity}"></script>`;
}

export function createShellRenderer(indexPath: string, baseUrl: string, analyticsCode?: string) {
  // 프로덕션에서는 한 번만 읽는다. 개발에서는 Vite가 셸을 직접 서빙한다.
  const template = readFileSync(indexPath, "utf-8");
  const analytics = analyticsTag(analyticsCode);
  const tail = analytics ? `\n  ${analytics}` : "";
  // 치환 함수로 넘긴다 — 문자열로 넘기면 방 이름 속의 `$&` 같은 패턴이 해석된다
  return (path: string, ctx: ShellContext = {}): string =>
    template.replace("<!--APP_HEAD-->", () => renderHead(path, baseUrl, ctx) + tail);
}
