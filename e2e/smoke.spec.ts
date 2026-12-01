import { expect, test, type Page } from "@playwright/test";

/**
 * 실브라우저 스모크. 여러 탭이 실제 WebSocket으로 동기화되는지를 본다.
 * happy-dom으로는 확인할 수 없는 영역이다.
 */

async function setNickname(page: Page, nickname: string) {
  await page.addInitScript((n) => localStorage.setItem("nickname", n), nickname);
}

/**
 * 플레이어 목록의 항목.
 *
 * 닉네임만으로 찾으면 시스템 채팅("○○님이 입장했습니다")까지 걸려
 * strict mode violation이 난다. 대기실에서 `listitem`은 PlayerList뿐이다.
 */
const playerItem = (page: Page, nickname: string) =>
  page.getByRole("listitem").filter({ hasText: nickname });

test("로비가 뜬다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "라이어 게임" })).toBeVisible();
  await expect(page.getByText("게임 방법")).toBeVisible();
});

test("방을 만들면 대기실로 들어간다", async ({ page }) => {
  await setNickname(page, "호스트");
  await page.goto("/create");
  await page.getByPlaceholder("방 이름을 입력하세요").fill("스모크방");
  await page.getByRole("button", { name: "방 만들기" }).click();

  await expect(page).toHaveURL(/\/room\/[A-Za-z0-9_-]+/);
  await expect(page.getByText("게임 설정")).toBeVisible();
  await expect(playerItem(page, "호스트")).toBeVisible();
  // 혼자면 시작할 수 없다 (최소 4명)
  await expect(page.getByRole("button", { name: /최소 4명/ })).toBeDisabled();

  // 방을 만든 직후 자기 자신에게 재접속하면 안 된다.
  // 채팅에 남는 시스템 메시지가 그 증거다 (client/integration.test.ts의 짝).
  await expect(page.getByText("접속이 끊겼습니다")).toHaveCount(0);
});

test("★ 두 번째 참가자가 첫 번째 화면에 실시간으로 나타난다", async ({ browser }) => {
  const hostCtx = await browser.newContext();
  const hostPage = await hostCtx.newPage();
  await setNickname(hostPage, "앨리스");
  await hostPage.goto("/create");
  await hostPage.getByPlaceholder("방 이름을 입력하세요").fill("동기화방");
  await hostPage.getByRole("button", { name: "방 만들기" }).click();
  await expect(hostPage).toHaveURL(/\/room\//);
  const roomUrl = hostPage.url();

  const guestCtx = await browser.newContext();
  const guestPage = await guestCtx.newPage();
  await setNickname(guestPage, "보라매");
  await guestPage.goto(roomUrl);

  // 서버 상태가 양쪽에 반영된다
  await expect(playerItem(hostPage, "보라매")).toBeVisible();
  await expect(playerItem(guestPage, "앨리스")).toBeVisible();
  await expect(guestPage.getByText("호스트가 게임을 시작할 때까지")).toBeVisible();

  await hostCtx.close();
  await guestCtx.close();
});

test("채팅이 두 탭 사이를 왕복한다", async ({ browser }) => {
  const a = await browser.newContext(); const pa = await a.newPage();
  await setNickname(pa, "앨리스");
  await pa.goto("/create");
  await pa.getByPlaceholder("방 이름을 입력하세요").fill("채팅방");
  await pa.getByRole("button", { name: "방 만들기" }).click();
  await expect(pa).toHaveURL(/\/room\//);

  const b = await browser.newContext(); const pb = await b.newPage();
  await setNickname(pb, "보라매");
  await pb.goto(pa.url());
  await expect(playerItem(pb, "앨리스")).toBeVisible();

  await pb.getByPlaceholder("메시지 입력…").fill("안녕하세요");
  await pb.getByRole("button", { name: "전송" }).click();
  await expect(pa.getByText("안녕하세요")).toBeVisible();

  await a.close(); await b.close();
});

test("없는 방으로 가면 로비로 돌아온다", async ({ page }) => {
  await setNickname(page, "길잃은사람");
  await page.goto("/room/EXISTS-NOT");
  await expect(page).toHaveURL("/");
});

test("강퇴당하면 안내와 함께 로비로 돌아간다", async ({ browser }) => {
  const a = await browser.newContext(); const host = await a.newPage();
  await setNickname(host, "앨리스");
  await host.goto("/create");
  await host.getByPlaceholder("방 이름을 입력하세요").fill("강퇴방");
  await host.getByRole("button", { name: "방 만들기" }).click();
  await expect(host).toHaveURL(/\/room\//);

  const b = await browser.newContext(); const guest = await b.newPage();
  await setNickname(guest, "보라매");
  await guest.goto(host.url());
  await expect(playerItem(host, "보라매")).toBeVisible();

  await playerItem(host, "보라매").getByRole("button", { name: "강퇴" }).click();

  // 예전에는 안내 없이 멈춘 방 화면이 그대로 남았다
  await expect(guest).toHaveURL("/");
  await expect(guest.getByText("호스트가 방에서 내보냈습니다")).toBeVisible();
  await expect(playerItem(host, "보라매")).toHaveCount(0);

  await a.close(); await b.close();
});

test("★ 라운드 중 뒤로가기는 바로 나가지 않고 확인을 받는다", async ({ browser }) => {
  const contexts = [];
  const hostCtx = await browser.newContext(); contexts.push(hostCtx);
  const host = await hostCtx.newPage();
  await setNickname(host, "앨리스");
  await host.goto("/create");
  await host.getByPlaceholder("방 이름을 입력하세요").fill("뒤로가기방");
  await host.getByRole("button", { name: "방 만들기" }).click();
  await expect(host).toHaveURL(/\/room\//);

  // 손님은 **로비에서 방을 눌러** 들어온다. 주소를 직접 열면 뒤로가기가 사이트를
  // 떠나는 것이라(페이지 언로드 → 재접속 유예) 앱이 가로채는 경우가 아니다.
  const guests = [];
  for (const name of ["보라매", "캐럴", "데이브"]) {
    const ctx = await browser.newContext(); contexts.push(ctx);
    const page = await ctx.newPage();
    await setNickname(page, name);
    await page.goto("/");
    // 다른 테스트의 방이 목록에 잠깐 남아 있을 수 있다. 이름으로 이 방의 카드를 고른다
    await page.getByRole("heading", { name: "뒤로가기방" })
      .locator("xpath=ancestor::div[.//button][1]")
      .getByRole("button", { name: "참가" }).click();
    await expect(page).toHaveURL(/\/room\//);
    await expect(playerItem(host, name)).toBeVisible();
    guests.push(page);
  }

  await host.getByRole("button", { name: "게임 시작" }).click();
  const guest = guests[0]!;
  await expect(guest.getByText("당신의 제시어")).toBeVisible();
  // 제시어 확인에 남은 시간이 보인다 (상한 60초)
  await expect(guest.getByText(/^0:[0-5]\d$/).first()).toBeVisible();

  await guest.goBack();
  await expect(guest.getByRole("alertdialog")).toBeVisible();
  await expect(guest).toHaveURL(/\/room\//);
  // 아직 방에 있다 — 호스트 화면에서 사라지지 않았다
  await expect(playerItem(host, "보라매")).toBeVisible();

  await guest.getByRole("button", { name: "계속 하기" }).click();
  await expect(guest.getByRole("alertdialog")).toHaveCount(0);
  await expect(guest.getByText("당신의 제시어")).toBeVisible();

  for (const c of contexts) await c.close();
});

// ── 레이아웃 (체크리스트 K절) ──────────────────────────
// 브라우저만 레이아웃을 계산한다. happy-dom에서는 모든 요소의 높이가 0이라 아래 두 가지를
// 확인할 수 없다.

test("★ 데스크톱 채팅은 메시지가 쌓여도 입력창과 최신 메시지가 화면 안에 있다", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await setNickname(page, "앨리스");
  await page.goto("/create");
  await page.getByPlaceholder("방 이름을 입력하세요").fill("채팅높이방");
  await page.getByRole("button", { name: "방 만들기" }).click();
  await expect(page).toHaveURL(/\/room\//);

  // 여러 줄로 접히는 긴 메시지 6개면 패널 높이를 넘긴다 (속도 제한: 4초에 6건)
  const input = page.getByPlaceholder("메시지 입력…");
  for (let i = 1; i <= 6; i++) {
    await input.fill(`${i}번째 ${"가나다라마바사 ".repeat(22)}`);
    await input.press("Enter");
  }
  await expect(page.getByText(/^6번째/)).toBeVisible();

  // 예전에는 패널이 메시지만큼 길어져 페이지가 늘어나고 입력창이 화면 아래로 밀렸다
  await expect(input).toBeInViewport({ ratio: 1 });
  await expect(page.getByText(/^6번째/)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    "페이지가 채팅 때문에 길어지지 않는다").toBeLessThanOrEqual(1);

  await ctx.close();
});

test("★ 단계가 바뀌면 화면이 맨 위에서 시작한다 (폰)", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  const host = await ctx.newPage();
  await setNickname(host, "앨리스");
  await host.goto("/create");
  await host.getByPlaceholder("방 이름을 입력하세요").fill("스크롤방");
  await host.getByRole("button", { name: "방 만들기" }).click();
  await expect(host).toHaveURL(/\/room\//);
  const roomId = host.url().split("/room/")[1]!;

  // 10명을 채운다 (나머지는 브라우저 없이). 사람이 적으면 화면이 바뀌는 순간 페이지가
  // 화면보다 짧아져 스크롤이 저절로 0이 되므로, 이 문제가 드러나지 않는다.
  const { Client } = await import("@colyseus/sdk");
  const guests = [];
  for (let i = 1; i <= 9; i++) {
    guests.push(await new Client(baseURL!.replace(/^http/, "ws")).joinById(roomId, { nickname: `손님${i}` }));
  }
  await host.getByRole("button", { name: "게임 시작" }).click();
  await host.getByText("탭하여 확인").click();
  await host.getByRole("button", { name: "확인 완료" }).click();

  // 접혀 있던 참가자 목록을 펼쳐 끝까지 내려 둔다 — 토론에서 아래쪽 사람을 찾아 내려간 상황
  await host.getByRole("button", { name: /^참가자/ }).click();
  await host.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await host.evaluate(() => window.scrollY), "아래로 내려와 있다").toBeGreaterThan(100);

  // 다음 단계(순서 추첨)도 10줄이라 화면보다 길다. 예전에는 내려온 위치가 그대로 남았다
  for (const g of guests) g.send("check-word", {});
  await expect(host.getByText(/발언 순서/)).toBeVisible();
  expect(await host.evaluate(() => window.scrollY)).toBe(0);

  await Promise.all(guests.map((g) => g.leave()));
  await ctx.close();
});

// 한줄 설명 목록 (K4). 닉네임 칸이 고정폭 96px이었을 때는 10자 닉네임이 어느 화면에서나
// 5자쯤에서 잘렸고, 폰에서는 설명 칸이 130px쯤으로 좁아졌다.
for (const [label, viewport, mobile] of [
  ["폰 — 닉네임 아래에 설명", { width: 360, height: 640 }, true],
  ["데스크톱 — 한 줄", { width: 1280, height: 800 }, false],
] as const) {
  test(`★ 한줄 설명 목록에서 10자 닉네임이 잘리지 않는다 (${label})`, async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
    const host = await ctx.newPage();
    await setNickname(host, "열글자닉네임입니다요");
    await host.goto("/create");
    await host.getByPlaceholder("방 이름을 입력하세요").fill("설명목록방");
    await host.getByRole("button", { name: "방 만들기" }).click();
    await expect(host).toHaveURL(/\/room\//);
    const roomId = host.url().split("/room/")[1]!;

    const { Client } = await import("@colyseus/sdk");
    const guests = [];
    for (const n of ["WWWWWWWWWW", "손님둘", "손님셋"]) {
      guests.push(await new Client(baseURL!.replace(/^http/, "ws")).joinById(roomId, { nickname: n }));
    }
    await host.getByRole("button", { name: "게임 시작" }).click();
    await host.getByText("탭하여 확인").click();
    await host.getByRole("button", { name: "확인 완료" }).click();
    for (const g of guests) g.send("check-word", {});
    await expect(host.getByRole("heading", { name: "한줄 설명" })).toBeVisible({ timeout: 20_000 });

    // 줄마다: 닉네임이 잘렸는가, 닉네임과 설명 칸이 어디에 놓였는가
    const rows = await host.locator("main ol > li").evaluateAll((items) => items.map((li) => {
      const [, nick, desc] = [...li.children] as HTMLElement[];
      const n = nick!.getBoundingClientRect(), d = desc!.getBoundingClientRect();
      return {
        text: nick!.textContent,
        cut: nick!.scrollWidth - nick!.clientWidth,
        nickLeft: Math.round(n.left), nickTop: n.top, nickBottom: n.bottom,
        descLeft: Math.round(d.left), descTop: d.top, descText: desc!.textContent!.trim(),
        inside: d.right <= li.getBoundingClientRect().right,
      };
    }));
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r.cut, `"${r.text}"가 잘리지 않는다`).toBeLessThanOrEqual(0);
      expect(r.inside, "설명 칸이 카드 안에 있다").toBe(true);
    }
    expect(rows.map((r) => r.text).sort()).toEqual(["WWWWWWWWWW", "손님둘", "손님셋", "열글자닉네임입니다요"]);

    const speaking = rows.find((r) => r.descText === "말하는 중…")!;
    expect(speaking, "지금 말하는 사람의 줄이 있다").toBeTruthy();
    if (mobile) {
      expect(speaking.descTop, "설명이 닉네임 아래 줄에 있다").toBeGreaterThanOrEqual(speaking.nickBottom - 1);
      expect(speaking.descLeft, "닉네임과 왼쪽을 맞춘다").toBe(speaking.nickLeft);
    } else {
      expect(Math.abs(speaking.descTop - speaking.nickTop), "닉네임과 같은 줄에 있다").toBeLessThan(4);
      // 모든 줄의 설명이 같은 자리에서 시작한다 (닉네임 열 폭 = 가장 긴 닉네임)
      expect(new Set(rows.map((r) => r.descLeft)).size).toBe(1);
    }

    await Promise.all(guests.map((g) => g.leave()));
    await ctx.close();
  });
}
