#!/usr/bin/env node
/**
 * UI 캡처 — 모든 화면을 여러 화면 크기로 찍고, 레이아웃 문제를 함께 잰다.
 *
 * **왜 필요한가.** 레이아웃은 내용이 가장 길 때(10명·10자 닉네임·100자 설명) 그리고
 * 화면이 가장 좁을 때(360px) 깨진다. 손으로는 그 조합을 만들 수 없다 — 10명을 모아
 * 최후 변론까지 가야 하기 때문이다. 이 스크립트는 봇을 **직접 조종해** 단계마다
 * 멈춰 세우고, 브라우저 한 장(호스트)의 화면을 찍는다.
 *
 *   npm run build
 *   node scripts/ui-shots.mjs                              전체 (크기 5 × 시나리오 2)
 *   node scripts/ui-shots.mjs --sizes 360x640 --scenarios max
 *   node scripts/ui-shots.mjs --help
 *
 * 결과는 `ui-review/shots/<크기>-<시나리오>/` 에 쌓인다 (git에 올리지 않는다).
 * 스크린샷마다 측정값이 `index.json`에 같이 남는다: 가로 넘침, 가려진 버튼,
 * 44px 미만 터치 영역, 잘린 글자, 하단 고정 바 뒤에 숨는 내용.
 *
 * 브라우저는 E2E와 같이 로컬 Edge를 쓴다 (`channel: "msedge"`). 서버는 프로덕션
 * 빌드를 직접 띄우고 **웹훅을 비운다** — 피드백 창은 `/api/config` 응답만 가로채서
 * 열어 보고, 전송은 요청 단계에서 막는다.
 *
 * 이 방법으로 볼 수 없는 것: 화면 키보드, iOS Safari의 주소창·홈 바, 움직임.
 */
import { chromium } from "@playwright/test";
import { Client } from "@colyseus/sdk";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";

// ── 옵션 ─────────────────────────────────────────────

const HELP = `
UI 캡처 — 모든 화면을 여러 크기로 찍고 레이아웃 문제를 잰다.

  --sizes <목록>      쉼표로 구분 (기본 360x640,375x667,390x844,768x1024,1280x800)
  --scenarios <목록>  basic, max (기본 둘 다)
                      basic  5명 · 짧은 글 · 관전자와 접속 끊김 배너 포함
                      max    10명 · 10자 닉네임 · 100자 설명 · 200자 채팅
  --jobs <수>         동시에 돌릴 조합 수 (기본 3)
  --out <폴더>        결과 폴더 (기본 ui-review)
  --url <주소>        이미 떠 있는 서버를 쓴다 (기본: 조합마다 프로덕션 빌드를 따로 띄운다)
  --port <포트>       직접 띄울 때의 첫 포트 (기본 4174, 조합마다 하나씩 올라간다)
  --headed            브라우저 창을 띄운다
`;

function parseArgs(argv) {
  const o = {
    sizes: "360x640,375x667,390x844,768x1024,1280x800", scenarios: "basic,max",
    jobs: 3, out: "ui-review", url: null, port: 4174, headed: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case "--sizes": o.sizes = next(); break;
      case "--scenarios": o.scenarios = next(); break;
      case "--jobs": o.jobs = Number(next()); break;
      case "--out": o.out = next(); break;
      case "--url": o.url = next(); break;
      case "--port": o.port = Number(next()); break;
      case "--headed": o.headed = true; break;
      case "-h": case "--help": console.log(HELP); process.exit(0);
      default: console.error(`알 수 없는 옵션: ${a}\n${HELP}`); process.exit(1);
    }
  }
  return o;
}
const opts = parseArgs(process.argv.slice(2));

// ── 내용 ─────────────────────────────────────────────

/** 글자 수를 정확히 n으로 맞춘다 (상한 길이의 입력을 만들 때). */
const fit = (s, n) => [...s.repeat(Math.ceil(n / [...s].length))].slice(0, n).join("");

const SCENARIOS = {
  basic: {
    id: "basic", long: false, viewer: "호스트", roomName: "금요일 라이어",
    bots: ["민수", "지영", "현우", "수빈"], guest: "손님",
  },
  max: {
    id: "max", long: true, viewer: "열글자닉네임입니다요",
    roomName: "스무글자짜리아주아주긴방이름테스트방입니",
    // 10자 닉네임. 하나는 폭이 가장 넓은 라틴 대문자로 채운다
    bots: ["일번아주긴닉네임이요", "이번아주긴닉네임이요", "삼번아주긴닉네임이요", "WWWWWWWWWW",
      "오번아주긴닉네임이요", "육번아주긴닉네임이요", "칠번아주긴닉네임이요", "팔번아주긴닉네임이요",
      "구번아주긴닉네임이요"],
    guest: "손님도열글자닉네임요",
  },
};

const SHORT_DESC = ["바다에서 볼 수 있어요", "생각보다 커요", "아이들이 좋아해요", "여름에 자주 봐요",
  "집에서도 볼 수 있어요", "먹어 본 적 있어요", "색이 예뻐요", "소리가 나요", "책에서 봤어요", "비싸요"];
const LONG_DESC = [
  fit("이건 설명하기가 꽤 어려운데 일단 다들 한 번쯤은 본 적이 있을 거고 크기는 생각보다 다양합니다 ", 100),
  // 띄어쓰기 없는 긴 문자열 — 줄바꿈이 되지 않으면 카드 밖으로 나간다
  fit("https://example.com/this-is-a-very-long-unbroken-string-", 100),
  fit("ㅋ", 100),
];
const SHORT_CHAT = ["3번 설명이 좀 이상한데요", "저는 아니에요 진짜로", "ㅋㅋㅋㅋ", "그럼 누구죠?", "일단 2번 찍을게요"];
const LONG_CHAT = [
  fit("제가 보기에는 세 번째 분 설명이 너무 두루뭉술해서 의심스러운데 다른 분들은 어떻게 생각하시는지 궁금합니다 ", 200),
  fit("ㅋ", 200),
  fit("wwwwwwwwww", 200),
];

const SIZE_RE = /^(\d+)x(\d+)$/;
const sizes = opts.sizes.split(",").map((s) => {
  const m = SIZE_RE.exec(s.trim());
  if (!m) { console.error(`화면 크기 형식이 틀렸다: ${s}`); process.exit(1); }
  const w = Number(m[1]), h = Number(m[2]);
  return { id: `${w}x${h}`, w, h, touch: w < 1024 };
});
const scenarios = opts.scenarios.split(",").map((s) => {
  const sc = SCENARIOS[s.trim()];
  if (!sc) { console.error(`알 수 없는 시나리오: ${s}`); process.exit(1); }
  return sc;
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(cond, what, timeoutMs = 30_000) {
  const t0 = Date.now();
  for (;;) {
    const v = await cond();
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) throw new Error(`시간 초과: ${what}`);
    await sleep(40);
  }
}

// ── 측정 (페이지 안에서 실행된다) ─────────────────────

/**
 * 지금 화면의 레이아웃 문제를 잰다. 문자열로 직렬화되어 브라우저에서 돈다.
 *
 *   wide      화면 밖으로 나간 요소 (가로 스크롤의 원인)
 *   targets   누를 수 있는 요소의 크기와 가려짐 여부
 *   trunc     말줄임으로 잘린 글자
 *   spill     자기 상자 밖으로 삐져나온 글자
 *   underBar  스크롤을 끝까지 내려도 하단 고정 바 뒤에 남는 높이(px)
 */
function auditPage() {
  const vw = window.innerWidth, vh = window.innerHeight, de = document.documentElement;
  const short = (s, n = 48) => {
    s = String(s || "").replace(/\s+/g, " ").trim();
    return s.length > n ? `${s.slice(0, n)}…` : s;
  };
  const label = (el) => {
    const t = el.getAttribute("aria-label") || el.getAttribute("placeholder")
      || el.innerText || el.getAttribute("title") || el.value || "";
    return `${el.tagName.toLowerCase()}「${short(t)}」`;
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.visibility === "visible" && cs.display !== "none";
  };
  const box = (r) => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
  const all = [...document.querySelectorAll("body *")].filter(visible);

  // 화면 아래에 붙은 고정 요소 (모바일 채팅 바 또는 펼친 시트)
  let bar = null;
  for (const el of all) {
    if (getComputedStyle(el).position !== "fixed") continue;
    const r = el.getBoundingClientRect();
    if (r.width >= vw * 0.9 && Math.abs(r.bottom - vh) < 2 && r.height > 20 && r.height < vh * 0.95) {
      if (!bar || r.top < bar.top) bar = r;
    }
  }

  // 화면 밖으로 나간 요소 — 부모도 나갔으면 부모만 남긴다
  const wideSet = new Set(all.filter((el) => {
    const r = el.getBoundingClientRect();
    return r.right > vw + 1 || r.left < -1;
  }));
  const wide = [...wideSet].filter((el) => !wideSet.has(el.parentElement))
    .map((el) => ({ el: label(el), ...box(el.getBoundingClientRect()) }));

  const targets = all
    .filter((el) => el.matches("button, a[href], input, select, textarea, summary, [role=button]"))
    .map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      // 가운데와 네 귀퉁이 안쪽에서 맨 위 요소가 자신인지 본다
      const pts = [[0.5, 0.5], [0.15, 0.25], [0.85, 0.25], [0.15, 0.75], [0.85, 0.75]]
        .map(([fx, fy]) => [r.left + r.width * fx, r.top + r.height * fy]);
      // 안에서 스크롤되는 상자(참가자 목록·채팅)의 보이는 범위. 그 밖으로 넘겨진 요소는
      // "가려진" 것이 아니라 스크롤로 꺼낼 수 있는 것이다
      let clip = { top: 0, bottom: vh };
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        if (getComputedStyle(a).overflowY === "visible") continue;
        const ar = a.getBoundingClientRect();
        clip = { top: Math.max(clip.top, ar.top), bottom: Math.min(clip.bottom, ar.bottom) };
      }
      let onScreen = 0, covered = 0, by = "";
      for (const [x, y] of pts) {
        if (x < 0 || y < clip.top || x >= vw || y >= clip.bottom) continue;
        onScreen++;
        const top = document.elementFromPoint(x, y);
        if (top && top !== el && !el.contains(top) && !top.contains(el)) {
          covered++;
          by ||= `${label(top)} .${short(top.className?.baseVal ?? top.className, 60)}`;
        }
      }
      return {
        el: label(el), ...box(r), by,
        state: onScreen === 0 ? "offscreen" : covered === 0 ? "ok" : covered === onScreen ? "covered" : "partial",
        disabled: !!el.disabled, inMain: !!el.closest("main"),
        font: el.matches("input, select, textarea") ? parseFloat(cs.fontSize) : undefined,
      };
    });

  const trunc = [], spill = [], tiny = {};
  for (const el of all) {
    const cs = getComputedStyle(el);
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && cs.overflowX === "hidden"
        && !el.matches("input, textarea")) {
      trunc.push({ el: label(el), text: short(el.innerText, 80), w: el.clientWidth, need: el.scrollWidth });
    }
    if (!hasText) continue;
    const fs = parseFloat(cs.fontSize);
    if (fs < 12) tiny[fs] = short(el.innerText, 30);
    // 글자가 자기를 감싼 "상자"(배경·테두리·잘림이 있는 가장 가까운 조상) 밖으로 나갔는가
    let anc = el.parentElement;
    while (anc && anc !== document.body) {
      const a = getComputedStyle(anc);
      const boxed = a.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(a.borderTopWidth) > 0
        || a.overflowX !== "visible";
      if (boxed) break;
      anc = anc.parentElement;
    }
    if (anc && anc !== document.body) {
      const r = el.getBoundingClientRect(), p = anc.getBoundingClientRect();
      if (r.right > p.right + 1 || r.left < p.left - 1) {
        spill.push({ el: label(el), over: Math.round(Math.max(r.right - p.right, p.left - r.left)), in: label(anc) });
      }
    }
  }

  // 끝까지 내렸을 때 본문의 마지막 내용이 고정 바 뒤에 남는가
  const atBottom = window.scrollY + vh >= de.scrollHeight - 2;
  let underBar = null;
  const main = document.querySelector("main");
  if (bar && main && atBottom) {
    let maxBottom = 0;
    for (const el of main.querySelectorAll("*")) {
      if (!visible(el) || el.children.length > 0) continue;
      maxBottom = Math.max(maxBottom, el.getBoundingClientRect().bottom);
    }
    underBar = Math.round(maxBottom - bar.top);
  }

  return {
    vw, vh, scrollY: Math.round(window.scrollY), scrollH: de.scrollHeight, scrollW: de.scrollWidth,
    bar: bar ? { top: Math.round(bar.top), h: Math.round(bar.height) } : null,
    atBottom, underBar, wide, targets, trunc, spill, tiny,
  };
}

// ── 봇 ───────────────────────────────────────────────

/** 스스로 움직이지 않는 봇. 시키는 것만 한다 (scripts/bots.mjs와 달리). */
class Bot {
  constructor(wsUrl, name) { this.client = new Client(wsUrl); this.name = name; this.s = null; }
  bind(room) {
    this.room = room;
    this.id = room.sessionId;
    room.onStateChange((state) => { this.s = state.toJSON(); });
  }
  async create(options) { this.bind(await this.client.create("liar", { nickname: this.name, ...options })); return this; }
  async join(roomId, password) {
    this.bind(await this.client.joinById(roomId, { nickname: this.name, password }));
    return this;
  }
  get me() { return this.s?.players?.[this.id]; }
  send(type, payload = {}) { this.room.send(type, payload); }
  /** 소켓만 끊는다 (정상 퇴장이 아니다 → 서버가 유예를 걸고 게임을 멈춘다). */
  drop() {
    this.token = this.room.reconnectionToken;
    this.room.reconnection.enabled = false;
    this.room.connection.close(4010);
  }
  async reconnect() { this.bind(await this.client.reconnect(this.token)); }
  async leave() { try { await this.room?.leave(); } catch { /* 이미 닫혔다 */ } }
}

/**
 * 서버 앞에 세우는 TCP 중계기. `cut()`은 열린 연결을 전부 부수고 새 연결도 받지 않는다 —
 * 브라우저에는 네트워크가 끊긴 것과 똑같이 보인다. `open()`으로 다시 받는다.
 */
async function startRelay(base) {
  const target = new URL(base);
  const socks = new Set();
  let blocked = false;
  const srv = net.createServer((c) => {
    if (blocked) { c.destroy(); return; }
    const up = net.connect(Number(target.port || 80), target.hostname);
    for (const x of [c, up]) {
      socks.add(x);
      x.on("error", () => {});
      x.on("close", () => { socks.delete(x); c.destroy(); up.destroy(); });
    }
    c.pipe(up); up.pipe(c);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return {
    base: `http://localhost:${srv.address().port}`,
    cut() { blocked = true; for (const x of socks) x.destroy(); },
    open() { blocked = false; },
    close() { blocked = true; for (const x of socks) x.destroy(); srv.close(); },
  };
}

// ── 한 조합(화면 크기 × 시나리오) ─────────────────────

async function run(browser, baseOrPort, size, sc, outRoot) {
  // 조합마다 서버를 따로 띄운다 — 로비 목록이 다른 조합의 방으로 채워지지 않게
  const server = typeof baseOrPort === "number" ? await startServer(baseOrPort) : { base: baseOrPort, stop() {} };
  const base = server.base;
  const tag = `${size.id}-${sc.id}`;
  const dir = path.join(outRoot, "shots", tag);
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  const wsUrl = base.replace(/^http/, "ws");
  const log = (m) => console.log(`  [${tag}] ${m}`);
  const entries = [];
  const skipped = [];
  let seq = 0;

  const ctxOpts = {
    viewport: { width: size.w, height: size.h }, locale: "ko-KR",
    deviceScaleFactor: size.touch ? 2 : 1, isMobile: size.touch, hasTouch: size.touch,
  };
  const contexts = [];
  async function newPage(nickname) {
    const ctx = await browser.newContext(ctxOpts);
    contexts.push(ctx);
    // 피드백 버튼은 웹훅이 있어야 보인다. 서버는 비워 두고 응답만 바꿔 창을 연다.
    await ctx.route("**/api/config", (r) => r.fulfill({ json: { feedbackEnabled: true } }));
    await ctx.route("**/api/feedback", (r) => r.abort());
    if (nickname) await ctx.addInitScript((n) => localStorage.setItem("nickname", n), nickname);
    return ctx.newPage();
  }

  const bots = [];
  const relays = [];
  const extras = [];             // 로비를 채우는 방의 봇
  const obs = () => bots[0]?.s;  // 공개 상태는 아무 봇의 스냅샷으로 본다
  const phase = () => obs()?.phase;

  /**
   * 한 장 찍고 잰다.
   *   scroll  "keep"(그대로) | "top" | "bottom"
   *   both    스크롤이 있으면 맨 아래에서 한 장 더 찍는다 (하단 바 뒤에 숨는 내용 확인)
   *   fast    연출처럼 시간이 급할 때 — 프레임을 기다리지 않는다
   */
  async function shot(page, name, { note = "", scroll = "keep", both = false, fast = false, who = "호스트" } = {}) {
    if (scroll === "top") await page.evaluate(() => window.scrollTo(0, 0));
    if (scroll === "bottom") await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    if (!fast) await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const n = String(++seq).padStart(2, "0");
    const file = `${n}-${name}.jpg`;
    await page.screenshot({ path: path.join(dir, file), type: "jpeg", quality: 85 });
    const audit = await page.evaluate(auditPage);
    entries.push({ n, name, note, who, file, phase: phase() ?? "", audit });
    if (both && audit.scrollH > audit.vh + 8) {
      const y = audit.scrollY;
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const fileB = `${n}b-${name}.jpg`;
      await page.screenshot({ path: path.join(dir, fileB), type: "jpeg", quality: 85 });
      entries.push({ n: `${n}b`, name: `${name} (맨 아래)`, note, who, file: fileB, phase: phase() ?? "",
        audit: await page.evaluate(auditPage) });
      await page.evaluate((v) => window.scrollTo(0, v), y);
    }
  }

  /** 실패해도 나머지를 계속 찍는다. 무엇을 못 찍었는지는 index.json에 남긴다. */
  async function optional(what, fn) {
    try { await fn(); } catch (e) { skipped.push({ what, why: String(e.message).split("\n")[0] }); log(`건너뜀: ${what} — ${e.message.split("\n")[0]}`); }
  }

  const chatInput = (page) => page.locator('input[enterkeyhint="send"]');
  async function say(page, text) {
    await chatInput(page).fill(text);
    await chatInput(page).press("Enter");
  }

  try {
    // ── 로비 ──
    // 목록이 비어 있지 않게 방 두 개를 먼저 만든다 (긴 이름의 비공개 방 포함)
    const lobbyA = await new Bot(wsUrl, "동아리장").create({ roomName: "보드게임 동아리", isPublic: true });
    const lobbyB = await new Bot(wsUrl, "비밀방주인").create({
      roomName: fit("비밀번호가걸린아주긴이름의방", 20), isPublic: false, password: "1234",
    });
    extras.push(lobbyA, lobbyB, await new Bot(wsUrl, "동아리원").join(lobbyA.room.roomId));

    const V = await newPage(sc.viewer);
    await V.goto(`${base}/`);
    await V.getByRole("heading", { name: "방 목록" }).waitFor();
    await V.getByRole("heading", { name: "보드게임 동아리" }).waitFor();
    await V.evaluate(() => document.fonts.ready);
    await shot(V, "lobby", { note: "로비 — 방 목록", both: true });

    await optional("로비 비밀번호 창", async () => {
      await V.getByRole("heading", { name: /비밀번호가걸린/ })
        .locator("xpath=ancestor::div[.//button][1]").getByRole("button", { name: "참가" }).click();
      await V.getByPlaceholder("비밀번호").waitFor();
      await shot(V, "lobby-password", { note: "로비 — 비공개 방 비밀번호 창" });
      await V.getByRole("button", { name: "취소" }).click();
    });

    // ── 방 만들기 ──
    await V.goto(`${base}/create`);
    await V.getByPlaceholder("방 이름을 입력하세요").fill(sc.roomName);
    await V.getByRole("button", { name: "비공개" }).click();
    await shot(V, "create-private", { note: "방 만들기 — 비공개(비밀번호 입력 포함)", both: true });
    await V.getByRole("button", { name: "공개", exact: true }).click();
    await V.getByRole("button", { name: "방 만들기" }).click();
    await V.waitForURL(/\/room\//);
    const roomId = V.url().split("/room/")[1];
    const roomUrl = `${base}/room/${roomId}`;
    await V.getByText("게임 설정").waitFor();
    await shot(V, "waiting-alone", { note: "대기실 — 호스트 혼자", both: true });

    // ── 대기실 ──
    // 손님 자리를 하나 남기고 봇을 채운다 (max는 정원이 10명이라 손님이 나간 뒤 마지막 봇이 들어온다)
    const names = [...sc.bots];
    const late = sc.long ? names.pop() : null;
    for (const name of names) { bots.push(await new Bot(wsUrl, name).join(roomId)); await sleep(120); }
    await until(() => obs(), "봇 상태 수신");

    // 초대 링크로 처음 온 사람 — 입장 화면 → 호스트가 아닌 대기실
    const G = await newPage(null);
    await G.goto(roomUrl);
    await G.getByText("라이어 게임에 초대되었습니다").waitFor();
    await G.locator("form input").first().fill(sc.guest);
    await shot(G, "joingate", { note: "초대 링크 입장 화면", who: "손님" });
    await G.getByRole("button", { name: "참가" }).click();
    await G.getByText("호스트가 게임을 시작할 때까지").waitFor();
    for (const [i, b] of bots.slice(0, 3).entries()) b.send("chat", { text: (sc.long ? LONG_CHAT : SHORT_CHAT)[i] });
    await sleep(300);
    await shot(G, "waiting-guest", { note: "대기실 — 호스트가 아닌 참가자", who: "손님", both: true });
    await shot(V, "waiting-host", { note: "대기실 — 호스트, 인원이 찬 상태 (강퇴 버튼 포함)", both: true });

    await optional("비공개 방 입장 화면", async () => {
      const P = await newPage(null);
      await P.goto(`${base}/room/${lobbyB.room.roomId}`);
      await P.getByPlaceholder("방장에게 받은 비밀번호").waitFor();
      await shot(P, "joingate-private", { note: "초대 링크 입장 화면 — 비공개 방", who: "손님" });
      await P.context().close();
    });

    await G.getByRole("button", { name: "나가기", exact: true }).click();
    await G.context().close();
    if (late) bots.push(await new Bot(wsUrl, late).join(roomId));
    const total = bots.length + 1;
    await until(() => Object.keys(obs().players).length === total, "전원 입장");
    const viewerId = Object.values(obs().players).find((p) => p.nickname === sc.viewer).id;
    const botById = (id) => bots.find((b) => b.id === id);

    // 채팅 시트 (모바일만)
    if (size.w < 1024) {
      await optional("채팅 시트", async () => {
        await V.getByRole("button", { name: "채팅 열기" }).click();
        await sleep(450);
        await shot(V, "chat-sheet", { note: "대기실 — 채팅 시트를 펼친 상태" });
        await chatInput(V).fill(sc.long ? LONG_CHAT[0] : "안녕하세요");
        await shot(V, "chat-sheet-typing", { note: "채팅 시트 — 입력 중" });
        await chatInput(V).fill("");
        await V.getByRole("button", { name: "닫기", exact: true }).click();
        await sleep(350);
      });
    }

    // 토스트 — 채팅을 빠르게 보내면 뜬다 (4초에 6건)
    await optional("토스트", async () => {
      for (let i = 0; i < 9; i++) await say(V, `연속 메시지 ${i + 1}`);
      await V.getByText("메시지를 너무 빨리 보내고 있습니다").waitFor({ timeout: 3000 });
      await sleep(250);
      await shot(V, "toast", { note: "토스트 — 채팅 속도 제한 안내", scroll: "top" });
      await chatInput(V).fill("");
      await sleep(4200);          // 제한이 풀릴 때까지
    });

    // 토론이 캡처보다 먼저 끝나지 않게 시간을 넉넉히 잡는다
    const setting = (row, value) => V.locator("div.flex-wrap")
      .filter({ has: V.getByText(row, { exact: true }) }).getByRole("button", { name: value, exact: true }).click();
    await setting("토론 시간", "3분");
    await setting("변론 시간", "60초");
    await setting("설명 시간", "60초");
    await sleep(200);

    // ── 라운드 ──
    const descText = (i) => (sc.long ? LONG_DESC[i % LONG_DESC.length] : SHORT_DESC[i % SHORT_DESC.length]);
    const nextButton = () => V.locator("main button.px-8.py-4.rounded-xl").first();
    const row = (text) => V.locator("main li button[aria-pressed]").filter({ hasText: text }).first();
    let viewerWasLiar = false;

    /** 제시어 확인 → 설명 직전까지. */
    async function wordCheck(r, full) {
      await until(() => phase() === "word-check", "제시어 확인 시작");
      if (full) {
        await optional("라운드 시작 카드", async () => {
          await V.locator("p.text-4xl").waitFor({ timeout: 1000 });
          await shot(V, `r${r}-round-intro`, { note: "라운드 시작 카드 (1.2초)", fast: true });
        });
      }
      await V.getByText("탭하여 확인").waitFor();
      if (full) await shot(V, `r${r}-word-hidden`, { note: "제시어 확인 — 가려진 상태" });
      await V.getByText("탭하여 확인").click();
      await V.getByRole("button", { name: "확인 완료" }).waitFor();
      const liar = (await V.getByText("당신은 라이어입니다").count()) > 0;
      viewerWasLiar ||= liar;
      // 라이어 카드는 글자가 크다 — 좁은 화면에서 가장 위험한 화면이라 나올 때마다 찍는다
      if (full || liar) await shot(V, `r${r}-word-${liar ? "liar" : "shown"}`, { note: liar ? "제시어 확인 — 라이어" : "제시어 확인 — 제시어" });
      if (full || liar) {
        await optional("제시어 보기(헤더)", async () => {
          const b = await V.getByRole("button", { name: /제시어 보기/ }).boundingBox();
          await V.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
          await V.mouse.down();
          await sleep(120);
          await shot(V, `r${r}-peek`, { note: `헤더 — 제시어 보기를 누르고 있는 동안${liar ? " (라이어)" : ""}`, scroll: "top" });
          await V.mouse.up();
        });
      }
      await V.getByRole("button", { name: "확인 완료" }).click();
      await V.getByText("다른 참가자를 기다리는 중").waitFor();
      if (full) await shot(V, `r${r}-word-waiting`, { note: "제시어 확인 — 다른 사람을 기다리는 중 (이름 목록)", both: true });
      if (full) {
        await optional("나가기 확인 창", async () => {
          await V.getByRole("button", { name: "나가기", exact: true }).click();
          await V.getByRole("alertdialog").waitFor();
          await shot(V, `r${r}-leave-confirm`, { note: "나가기 확인 창" });
          await V.getByRole("button", { name: "계속 하기" }).click();
        });
      }
      for (const b of bots) b.send("check-word");
      return liar;
    }

    /** 순서 추첨 → 한줄 설명이 끝날 때까지. */
    async function describe(r, { full = false, pause = false } = {}) {
      await until(() => phase() === "order-reveal", "순서 추첨 시작");
      const t0 = Date.now();
      if (full) {
        await sleep(600);
        await shot(V, `r${r}-order-spin`, { note: "순서 추첨 — 도는 중", fast: true });
        await sleep(Math.max(0, 2300 - (Date.now() - t0)));
        await shot(V, `r${r}-order-done`, { note: "순서 추첨 — 결과", fast: true });
      }
      const done = new Set();
      let shotOther = false, shotTyping = false, shotMine = false, paused = !pause;
      for (;;) {
        const s = obs();
        if (!["order-reveal", "description", "description-reveal"].includes(s.phase)) break;
        if (s.phase === "description") {
          const idx = s.currentDescriberIndex, id = s.descriptionOrder[idx];
          const key = `${s.descriptionAttempts}:${idx}`;
          if (!done.has(key)) {
            done.add(key);
            if (id === viewerId) {
              const input = V.getByPlaceholder("제시어를 한 줄로 설명하세요");
              await input.waitFor();
              await sleep(700);        // 입력창을 화면 안으로 끌어오는 스크롤이 끝날 때까지
              if (full && !shotMine) await shot(V, `r${r}-desc-my-turn`, { note: "한줄 설명 — 내 차례 (스크롤은 앱이 맞춘 그대로)", both: true });
              await input.fill(descText(idx));
              if (full && !shotMine) await shot(V, `r${r}-desc-my-turn-typed`, { note: "한줄 설명 — 입력한 상태" });
              shotMine = true;
              await V.getByRole("button", { name: "제출" }).click();
            } else {
              if (!paused && idx >= 1) {
                paused = true;
                await optional("일시정지 배너", async () => {
                  const x = bots.find((b) => b.id !== id && b !== bots[0]);
                  x.drop();
                  await until(() => obs().isPaused, "일시정지", 5000);
                  await V.getByText("재접속을 기다리는 중").waitFor();
                  await shot(V, `r${r}-pause`, { note: "일시정지 배너 — 한 명의 접속이 끊김 (호스트에게는 건너뛰기 버튼)", scroll: "top" });
                  await x.reconnect();
                  await until(() => !obs().isPaused, "재개", 5000);
                });
              }
              if (full && !shotOther && (idx >= 1 || s.descriptionOrder.length < 2)) {
                shotOther = true;
                await shot(V, `r${r}-desc-other-turn`, { note: "한줄 설명 — 남의 차례", scroll: "top", both: true });
              }
              await sleep(150);
              botById(id).send("submit-description", { text: descText(idx) });
            }
          }
        } else if (s.phase === "description-reveal" && full && !shotTyping) {
          shotTyping = true;
          await sleep(900);
          await shot(V, `r${r}-desc-typing`, { note: "한줄 설명 — 제출된 설명이 타이핑되는 중", fast: true });
        }
        await sleep(40);
      }
    }

    /** 토론: 지목 대상을 정해 변론으로 넘긴다. target은 세션 ID 또는 "redo". */
    async function discuss(r, target, { full = false, label = "" } = {}) {
      await until(() => phase() === "discussion", "토론 시작");
      await V.getByText("누가 라이어일까요?").waitFor();
      const sfx = label ? `-${label}` : "";
      if (full) await shot(V, `r${r}-discussion${sfx}`, { note: `토론 — 시작${label ? ` (${label})` : ""}`, scroll: "top", both: true });
      if (full) {
        for (const [i, b] of bots.slice(0, 3).entries()) b.send("chat", { text: (sc.long ? LONG_CHAT : SHORT_CHAT)[i] });
        await sleep(300);
      }
      const targetId = target === "redo" ? "__REDO__" : target;
      // 대상 본인은 자신을 찍을 수 없다 — 다른 사람을 찍는다
      const other = bots.find((b) => b.id !== target).id;
      const voters = bots.filter((b) => b.id !== target);
      const half = Math.ceil(voters.length / 2);
      for (const b of voters.slice(0, half)) b.send("nominate", { targetId });
      await sleep(250);
      if (target !== viewerId) {
        await row(target === "redo" ? "설명 다시하기" : botById(target).name).click();
      } else {
        await row(botById(other).name).click();
      }
      await sleep(350);
      if (full) await shot(V, `r${r}-discussion-voted${sfx}`, { note: "토론 — 지목한 뒤 (득표 표시, 채팅 미리보기)", both: true });
      for (const b of voters.slice(half)) b.send("nominate", { targetId });
      if (target !== "redo" && target !== viewerId) botById(target).send("nominate", { targetId: other });
    }

    /** 변론 → 최종 투표 → 개표. 처형이 확정됐는지를 돌려준다. */
    async function trial(r, defendant, agree, { full = false, label = "" } = {}) {
      await until(() => phase() === "defense", "최후 변론 시작", 15_000);
      const sfx = label ? `-${label}` : "";
      const mine = defendant === viewerId;
      await V.getByText("최후 변론").waitFor();
      await sleep(300);
      if (full) await shot(V, `r${r}-defense${sfx}`, { note: mine ? "최후 변론 — 내가 피고" : "최후 변론 — 듣는 쪽 (채팅 입력이 잠긴다)", both: true });
      if (mine) {
        await say(V, sc.long ? LONG_CHAT[0] : "저 진짜 아니에요");
        await V.getByRole("button", { name: "변론 마치기" }).click();
      } else {
        botById(defendant).send("chat", { text: sc.long ? LONG_CHAT[0] : "저 진짜 아니에요" });
        await sleep(200);
        botById(defendant).send("end-defense");
      }

      await until(() => phase() === "final-vote", "최종 투표 시작");
      await V.getByText("최종 투표").waitFor();
      if (full) await shot(V, `r${r}-vote${sfx}`, { note: mine ? "최종 투표 — 피고 (투표 불가)" : "최종 투표 — 찬반 버튼", both: true });
      if (!mine) {
        await V.getByRole("button", { name: "찬성", exact: true }).click();
        await V.getByText(/투표 완료 —/).waitFor();
        if (full) await shot(V, `r${r}-vote-done${sfx}`, { note: "최종 투표 — 투표한 뒤 (기다리는 사람 이름)" });
      }
      for (const b of bots) if (b.id !== defendant) b.send("final-vote", { agree });

      await until(() => phase() === "vote-reveal", "개표 시작");
      const t0 = Date.now();
      if (full) {
        for (const [i, at] of [700, 2800, 4500].entries()) {
          await sleep(Math.max(0, at - (Date.now() - t0)));
          if (phase() !== "vote-reveal") break;
          await shot(V, `r${r}-reveal-${i + 1}${sfx}`, { note: `개표 — ${(at / 1000).toFixed(1)}초`, fast: true });
        }
        await sleep(Math.max(0, 6200 - (Date.now() - t0)));
        if (phase() === "vote-reveal") await shot(V, `r${r}-reveal-4${sfx}`, { note: "개표 — 라이어 공개", fast: true });
      }
      await until(() => phase() !== "vote-reveal", "개표 끝", 15_000);
      return obs().executionConfirmed;
    }

    /** 처형 뒤: 라이어였으면 정답 맞추기를 거친다. */
    async function afterExecution(r, defendant, full) {
      if (phase() !== "liar-guess") return;
      if (defendant === viewerId) {
        const input = V.getByPlaceholder("제시어를 입력하세요");
        await input.waitFor();
        await shot(V, `r${r}-guess-liar`, { note: "정답 맞추기 — 내가 라이어", both: true });
        await input.fill(sc.long ? fit("아주긴정답을적어본다", 50) : "고래");
        await shot(V, `r${r}-guess-liar-typed`, { note: "정답 맞추기 — 입력한 상태" });
        await V.getByRole("button", { name: "제출" }).click();
      } else {
        await V.getByText("라이어가 정답을 맞추는 중").waitFor();
        if (full) await shot(V, `r${r}-guess-waiting`, { note: "정답 맞추기 — 기다리는 쪽" });
        botById(defendant).send("liar-guess", { text: sc.long ? fit("아주긴오답을적어본다", 50) : "모르겠어요" });
      }
    }

    async function results(r, { full = false, last = false } = {}) {
      await until(() => phase() === "round-result", "라운드 결과", 20_000);
      await V.getByText("시민 제시어").waitFor();
      await sleep(300);
      if (full) await shot(V, `r${r}-result`, { note: "라운드 결과", scroll: "top", both: true });
      await nextButton().click();
      await until(() => phase() === "scoreboard", "점수판");
      await sleep(1800);                 // 세 박자 연출이 끝난 뒤
      if (full) await shot(V, `r${r}-scoreboard`, { note: "점수판", scroll: "top", both: true });
      await nextButton().click();
      if (last) await until(() => phase() === "match-result", "최종 결과");
    }

    /** 이번 라운드의 라이어가 봇이면 그 봇, 아니면(호스트가 라이어) 아무 봇. */
    const liarBotOr = (fallback) => (bots.find((b) => b.me?.amILiar) ?? fallback).id;

    // 1라운드 — 호스트가 피고가 된다. 모든 단계를 찍는다.
    log("1라운드");
    await V.getByRole("button", { name: "게임 시작" }).click();
    await wordCheck(1, true);
    await describe(1, { full: true });
    await until(() => phase() === "discussion", "토론 시작");

    // 관전자 — 게임 중에 들어온 사람의 화면과 접속 끊김 배너 (정원이 남는 basic에서만)
    if (!sc.long) {
      await optional("관전자 화면", async () => {
        // 관전자는 중계기를 거쳐 접속한다. 중계기의 연결을 부수면 진짜 네트워크 끊김이 된다
        // (브라우저의 오프라인 흉내는 이미 열린 소켓을 닫지 않는다).
        const relay = await startRelay(base);
        relays.push(relay);
        const enter = async (nickname) => {
          const page = await newPage(null);
          await page.goto(`${relay.base}/room/${roomId}`);
          await page.getByText("게임 중").waitFor();
          await page.locator("form input").first().fill(nickname);
          return page;
        };
        const S = await enter("관전하는사람");
        await shot(S, "r1-joingate-spectate", { note: "입장 화면 — 게임 중인 방 (관전 안내)", who: "관전자" });
        await S.getByRole("button", { name: "관전하기" }).click();
        await S.getByText("관전 중").first().waitFor({ timeout: 8000 });
        const joinedAt = Date.now();
        await sleep(300);
        await shot(S, "r1-spectator", { note: "관전자 — 토론 화면 (배너, 지목·채팅 불가)", who: "관전자", both: true });
        await shot(V, "r1-players-with-spectator", { note: "참가자 목록 — 관전자가 있는 상태", scroll: "bottom" });

        await optional("연결 끊김 배너 (재접속 중)", async () => {
          // SDK는 접속한 지 5초가 지나야 스스로 다시 붙으려 한다
          await sleep(Math.max(0, 5600 - (Date.now() - joinedAt)));
          relay.cut();
          await S.getByText("다시 연결하는 중").waitFor({ timeout: 5000 });
          await shot(S, "r1-conn-retrying", { note: "연결 끊김 배너 — 자동 재접속 중", who: "관전자", scroll: "top" });
        });
        await S.context().close();

        await optional("연결 끊김 배너 (재접속 실패)", async () => {
          // 접속 직후에 끊기면 SDK가 재시도하지 않는다 → 곧장 "다시 연결" 버튼이 나온다
          relay.open();
          const S2 = await enter("관전자둘");
          await S2.getByRole("button", { name: "관전하기" }).click();
          await S2.getByText("관전 중").first().waitFor({ timeout: 8000 });
          await sleep(400);
          relay.cut();
          await S2.getByRole("button", { name: /다시 연결/ }).waitFor({ timeout: 8000 });
          await shot(S2, "r1-conn-lost", { note: "연결 끊김 배너 — 재접속 실패 (다시 연결 버튼)", who: "관전자", scroll: "top" });
          await S2.context().close();
        });
      });
    }

    await discuss(1, viewerId, { full: true });
    const hung1 = await trial(1, viewerId, true, { full: true });
    if (hung1) await afterExecution(1, viewerId, true);
    await results(1, { full: true });

    // 2라운드 — 봇이 피고. 첫 투표는 부결시켜 "마지막 토론"을 보고, 일시정지 배너도 여기서 찍는다.
    log("2라운드");
    const liar2 = await wordCheck(2, false);
    await describe(2, { pause: true });
    await until(() => phase() === "discussion", "토론 시작");
    const target2 = liarBotOr(bots[1]);
    await discuss(2, target2);
    await trial(2, target2, false, { full: true, label: "부결" });
    await discuss(2, target2, { full: true, label: "마지막" });
    const hung2 = await trial(2, target2, true, { full: liar2 ? false : true, label: "가결" });
    if (hung2) await afterExecution(2, target2, true);
    await results(2, { full: false });

    // 3라운드 — "설명 다시하기"를 한 번 거친 뒤 끝낸다. 최종 결과까지.
    log("3라운드");
    await wordCheck(3, false);
    await describe(3);
    await discuss(3, "redo", { full: true, label: "다시하기" });
    await describe(3);
    const target3 = liarBotOr(bots[2]);
    await discuss(3, target3, { full: true, label: "다시하기소진" });
    const hung3 = await trial(3, target3, true);
    if (hung3) await afterExecution(3, target3, false);
    await results(3, { full: true, last: true });

    await V.getByText("대기실로 돌아가기").waitFor();
    await sleep(400);
    await shot(V, "match-result", { note: "최종 결과", scroll: "top", both: true });
    await optional("피드백 창", async () => {
      await V.getByRole("button", { name: "피드백" }).click();
      await V.getByText("피드백 보내기").waitFor();
      await shot(V, "feedback", { note: "피드백 창" });
      await V.getByRole("button", { name: "닫기", exact: true }).click();
    });

    log(`끝 — ${entries.length}장${viewerWasLiar ? " (호스트가 라이어였던 라운드 있음)" : ""}`);
    return { tag, ok: true, viewerWasLiar };
  } catch (e) {
    log(`✖ 실패: ${e.message.split("\n")[0]}`);
    skipped.push({ what: "이후 전부", why: String(e.message).split("\n")[0], phase: phase() ?? "" });
    return { tag, ok: false, error: e.message };
  } finally {
    await fs.writeFile(path.join(dir, "index.json"), JSON.stringify({
      size: size.id, scenario: sc.id, players: bots.length + 1, viewerWasLiar: undefined, skipped, shots: entries,
    }, null, 1));
    await Promise.allSettled([...bots, ...extras].map((b) => b.leave()));
    await Promise.allSettled(contexts.map((c) => c.close()));
    for (const r of relays) r.close();
    server.stop();
  }
}

// ── 실행 ─────────────────────────────────────────────

async function startServer(port) {
  if (!existsSync("dist/server/index.js")) {
    console.error("dist/ 가 없다. 먼저 `npm run build` 를 돌릴 것.");
    process.exit(1);
  }
  // ⚠️ 웹훅을 비운다. 이 환경은 .env가 node 프로세스에 자동 주입될 수 있다 (CLAUDE.md)
  const child = spawn(process.execPath, ["dist/server/index.js"], {
    env: { ...process.env, NODE_ENV: "production", PORT: String(port), DISCORD_WEBHOOK_URL: "", GOATCOUNTER_CODE: "", LOG_LEVEL: "warn" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const base = `http://localhost:${port}`;
  await until(async () => {
    try { return (await fetch(`${base}/healthz`)).ok; } catch { return false; }
  }, "서버 시작", 20_000);
  const cfg = await (await fetch(`${base}/api/config`)).json();
  if (cfg.feedbackEnabled) {
    child.kill();
    throw new Error("서버에 웹훅이 설정되어 있다. 캡처를 중단한다.");
  }
  return { base, stop: () => child.kill() };
}

const browser = await chromium.launch({ channel: "msedge", headless: !opts.headed });
const outRoot = path.resolve(opts.out);

const jobs = [];
for (const sc of scenarios) for (const size of sizes) jobs.push({ size, sc });
console.log(`\n▶ ${opts.url ?? `포트 ${opts.port}부터`} · 조합 ${jobs.length}개 · 동시 ${opts.jobs}개 → ${outRoot}\n`);

const summary = [];
let cursor = 0;
await Promise.all(Array.from({ length: Math.min(opts.jobs, jobs.length) }, async () => {
  while (cursor < jobs.length) {
    const i = cursor++;
    const { size, sc } = jobs[i];
    summary.push(await run(browser, opts.url ? opts.url.replace(/\/$/, "") : opts.port + i, size, sc, outRoot));
  }
}));

await browser.close();

const failed = summary.filter((r) => !r.ok);
console.log(`\n  완료 ${summary.length - failed.length} / ${summary.length}`);
for (const f of failed) console.log(`  ✖ ${f.tag}: ${f.error.split("\n")[0]}`);
process.exit(failed.length ? 1 : 0);
