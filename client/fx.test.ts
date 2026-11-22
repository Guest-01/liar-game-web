/**
 * 연출(애니메이션) 회귀 테스트.
 *
 * 2026-11-22에 실제 게임을 띄워 측정한 문제들이다. 봇은 채팅을 하지 않아서 그동안
 * 드러나지 않았다 — 사람끼리 하면 가장 많이 채팅하는 순간(개표)에 연출이 깨졌다.
 *
 *   - 순서 추첨·개표 연출이 서버 상태가 바뀔 때마다(채팅 한 줄에도) 처음부터 다시 돌았다
 *   - 추첨이 실제 첫 발언자가 아닌 곳에서 멈췄고, 결과를 0.2초만 보여줬다
 *   - 연출 중 타이머를 숨기면서 자리까지 없애 화면이 20px씩 튀었다
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import type { Component } from "svelte";
import { game } from "./lib/connection.svelte.js";
import { player, snapshot } from "./testing/snapshot.js";
import { renderWith, stubFetch } from "./testing/render.js";
import type { RoomSnapshot } from "../shared/snapshot.js";
import { LIAR_REVEAL_MS, ORDER_REVEAL_MS, VOTE_REVEAL_MS } from "../shared/constants.js";
import { SPIN_HOLD_MS, SPIN_LAND_PAUSE_MS, buildSpin, spinAt } from "./fx/spin.js";

import OrderReveal from "./fx/OrderReveal.svelte";
import VoteReveal from "./game/VoteReveal.svelte";
import Description from "./game/Description.svelte";
import Timer from "./game/Timer.svelte";
import PhaseProgress from "./game/PhaseProgress.svelte";

/** 컴포넌트를 띄워 둔 채로 시간을 돌린다 (renderWith는 곧바로 내린다) */
function stage(Target: Component<any>, snap: RoomSnapshot, remainingMs: number) {
  game.snapshot = snap;
  game.mySessionId = "a";
  game.remainingMs = remainingMs;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = mount(Target, { target: host });
  flushSync();
  return {
    host,
    text: () => { flushSync(); return host.textContent ?? ""; },
    advance(ms: number) { vi.advanceTimersByTime(ms); flushSync(); },
    /** 서버가 패치를 보낸 상황 — 채팅 한 줄이 와서 스냅샷 객체가 새로 만들어진다 */
    patch() {
      game.snapshot = {
        ...game.snapshot!,
        chat: [...game.snapshot!.chat, { id: `m${Math.random()}`, senderId: "b", nickname: "보라매", text: "ㅋㅋ", at: 0 }],
      };
      flushSync();
    },
    stop() { unmount(app); host.remove(); },
  };
}

beforeEach(() => {
  stubFetch();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] });
});
afterEach(() => { vi.useRealTimers(); });

describe("추첨 타임라인 (순수 함수)", () => {
  it("★ 참가자 수와 첫 발언자가 무엇이든 마지막 걸음이 첫 발언자에게 닿는다", () => {
    for (let n = 2; n <= 10; n++) {
      for (let target = 0; target < n; target++) {
        const spin = buildSpin(n, target, ORDER_REVEAL_MS);
        const landed = spinAt(spin, spin.times.at(-1)!);
        expect(landed.index, `${n}명 중 ${target}번`).toBe(target);
        expect(spin.times.length, "적어도 한 바퀴는 돈다").toBeGreaterThanOrEqual(n);
      }
    }
  });

  it("점점 느려지고, 멈춘 모습과 결과를 볼 시간이 남는다", () => {
    const spin = buildSpin(4, 2, ORDER_REVEAL_MS);
    const gaps = spin.times.slice(1).map((t, i) => t - spin.times[i]!);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]!).toBeGreaterThan(gaps[i - 1]!);
    // 멈춘 뒤 재정렬 전까지, 그리고 재정렬된 결과를 보는 시간 (예전에는 합쳐서 0.2초였다)
    expect(spin.settleAt - spin.times.at(-1)!).toBeCloseTo(SPIN_LAND_PAUSE_MS, 5);
    expect(ORDER_REVEAL_MS - spin.settleAt).toBe(SPIN_HOLD_MS);
    expect(SPIN_HOLD_MS).toBeGreaterThanOrEqual(600);
  });

  it("시각만으로 모습이 정해진다 — 타이머가 늦게 돌아도 결말은 제때 온다", () => {
    const spin = buildSpin(5, 3, ORDER_REVEAL_MS);
    expect(spinAt(spin, 0)).toEqual({ index: 0, settled: false });
    expect(spinAt(spin, spin.settleAt - 1).settled).toBe(false);
    expect(spinAt(spin, spin.settleAt)).toEqual({ index: 3, settled: true });
    expect(spinAt(spin, 99_999)).toEqual({ index: 3, settled: true });
  });

  it("혼자여도 깨지지 않는다", () => {
    expect(spinAt(buildSpin(1, 0, ORDER_REVEAL_MS), 500).index).toBe(0);
  });
});

describe("순서 추첨 연출", () => {
  // 입장 순서 a·b·c·d, 첫 발언자는 c(캐럴)
  const reveal = () => snapshot({
    phase: "order-reveal", round: 1, phaseEndsAt: ORDER_REVEAL_MS, descriptionOrder: ["c", "a", "b", "d"],
  });
  const names = ["앨리스", "보라매", "캐럴", "데이브"];
  const highlighted = (host: HTMLElement) =>
    [...host.querySelectorAll("li")].find((li) => /bg-secondary|bg-primary /.test(li.className + " "))?.textContent?.trim() ?? "";

  it("★ 도중에 채팅이 와도 처음부터 다시 돌지 않는다", () => {
    const spin = buildSpin(4, 2, ORDER_REVEAL_MS);
    const view = stage(OrderReveal, reveal(), ORDER_REVEAL_MS);

    view.advance(1000);
    expect(highlighted(view.host)).toContain(names[spinAt(spin, 1000).index]!);

    view.patch();                                    // ← 예전에는 여기서 처음으로 돌아갔다
    view.advance(200);
    expect(highlighted(view.host)).toContain(names[spinAt(spin, 1200).index]!);
    expect(view.text()).toContain("정하는 중");

    view.advance(spin.settleAt - 1200 + 50);
    expect(view.text(), "제시간에 결과를 보여준다").toContain("캐럴님부터 시작합니다");
    view.stop();
  });

  it("★ 실제 첫 발언자에게 멈춘 뒤 발언 순서로 재정렬한다", () => {
    const spin = buildSpin(4, 2, ORDER_REVEAL_MS);
    const view = stage(OrderReveal, reveal(), ORDER_REVEAL_MS);

    view.advance(spin.times.at(-1)! + 50);           // 마지막 걸음 직후, 아직 재정렬 전
    expect(view.text()).toContain("정하는 중");
    expect(highlighted(view.host), "첫 발언자에게 멈춰 있다").toContain("캐럴");

    view.advance(SPIN_LAND_PAUSE_MS);
    const rows = [...view.host.querySelectorAll("li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim());
    expect(rows).toEqual(["1 캐럴", "2 앨리스", "3 보라매", "4 데이브"]);
    view.stop();
  });

  it("페이즈 도중에 들어오면(재접속) 처음부터가 아니라 그 시점부터 본다", () => {
    const view = stage(OrderReveal, reveal(), 300);  // 2.5초가 이미 지났다
    expect(view.text()).toContain("캐럴님부터 시작합니다");
    view.stop();
  });

  it("결과 줄의 자리를 미리 잡아 두어 멈출 때 아래가 밀리지 않는다", () => {
    const view = stage(OrderReveal, reveal(), ORDER_REVEAL_MS);
    expect(view.host.querySelector("p.h-7"), "빈 줄이 먼저 있다").not.toBeNull();
    expect(view.text()).not.toContain("부터 시작합니다");
    view.stop();
  });
});

describe("개표 연출", () => {
  const TOTAL = VOTE_REVEAL_MS + LIAR_REVEAL_MS;
  const executed = (over: Partial<RoomSnapshot> = {}) => snapshot({
    phase: "vote-reveal", phaseEndsAt: TOTAL, defendantId: "d", agreeCount: 3, disagreeCount: 0,
    executionConfirmed: true, defendantWasLiar: true, ...over,
  });

  it("★ 개표 중에 채팅이 와도 카운트다운이 처음으로 돌아가지 않는다", () => {
    const view = stage(VoteReveal, executed(), TOTAL);
    expect(view.text()).toContain("5초 후");

    view.advance(2100);
    expect(view.text()).toContain("3초 후");
    view.patch();                                    // ← 예전에는 5초로 돌아갔다
    view.advance(100);
    expect(view.text()).toContain("3초 후");
    view.stop();
  });

  it("★ 라이어 공개 중에 채팅이 와도 개표 화면으로 돌아가지 않고, 판정이 제때 나온다", () => {
    const view = stage(VoteReveal, executed(), TOTAL);
    view.advance(VOTE_REVEAL_MS + 300);              // 타이핑 중
    expect(view.text()).not.toContain("개표 결과");

    view.patch();
    view.advance(100);
    expect(view.text(), "개표 화면으로 되돌아가지 않는다").not.toContain("개표 결과");

    view.advance(2500);                              // 문장(11자 × 90ms) + 뜸 1.2초가 지났다
    expect(view.text()).toContain("맞습니다!");
    // 판정을 볼 시간이 넉넉히 남는다
    expect(TOTAL - (VOTE_REVEAL_MS + 300 + 100 + 2500)).toBeGreaterThan(3000);
    view.stop();
  });

  it("과반 미달이면 카운트다운만 하고 판정으로 넘어가지 않는다", () => {
    const view = stage(VoteReveal, executed({
      phaseEndsAt: VOTE_REVEAL_MS, executionConfirmed: false, defendantWasLiar: false, agreeCount: 1, disagreeCount: 2,
    }), VOTE_REVEAL_MS);
    view.advance(VOTE_REVEAL_MS + 2000);
    expect(view.text()).toContain("과반수 미달");
    expect(view.text()).not.toContain("맞습니다");
    expect(view.text()).not.toContain("아닙니다");
    view.stop();
  });

  it("라이어 공개 도중에 들어오면(재접속) 판정부터 본다", () => {
    const view = stage(VoteReveal, executed(), 2000);   // 10초가 이미 지났다
    expect(view.text()).toContain("맞습니다!");
    view.stop();
  });
});

describe("연출 중에도 화면이 튀지 않는다", () => {
  const typing = snapshot({ phase: "description", phaseEndsAt: 30_000, descriptionOrder: ["a", "b", "c", "d"] });
  const revealing = snapshot({
    phase: "description-reveal", phaseEndsAt: 3_500, descriptionOrder: ["a", "b", "c", "d"],
    players: { ...snapshot().players, a: player("a", "앨리스", { description: "맛있어요" }) },
  });

  it("★ 타이머는 숨기되 자리를 남긴다", () => {
    const shown = renderWith(Timer, typing, { remainingMs: 20_000 });
    const hidden = renderWith(Timer, revealing, { remainingMs: 3_000 });
    expect(shown).toContain("0:20");
    expect(shown).not.toContain("invisible");
    // 같은 크기의 상자가 보이지 않게 남아 있다 — 통째로 빠지면 목록이 16px 올라갔다
    expect(hidden).toContain("invisible");
    expect(hidden).toContain("rounded-full");
    expect(hidden, "숨긴 동안에는 실제 남은 시간을 싣지 않는다").not.toContain("0:03");
    expect(renderWith(Description, revealing, { remainingMs: 3_000 })).toContain("invisible");
  });

  it("★ 진행 바는 타이머가 없는 동안에도 트랙을 남긴다", () => {
    const active = renderWith(PhaseProgress, typing, { remainingMs: 15_000 });
    const idle = renderWith(PhaseProgress, revealing, { remainingMs: 3_000 });
    expect(active).toContain("progressbar");
    expect(idle).not.toContain("progressbar");
    expect(idle, "4px 트랙이 그대로 있다").toContain("h-1");
    expect(renderWith(PhaseProgress, snapshot({ phase: "waiting" }))).toContain("h-1");
  });
});

describe("점수판 연출", () => {
  // 직전: 앨리스 2점, 보라매 1점 → 보라매가 라이어로 이겨 +2 → 보라매 3점, 앨리스 2점
  const board = () => {
    const base = snapshot();
    return snapshot({
      phase: "scoreboard", round: 2, roundWinner: "liar", roundEndReason: "citizen-executed", revealedLiarId: "b",
      players: {
        ...base.players,
        a: { ...base.players.a!, score: 2, roundDelta: 0 },
        b: { ...base.players.b!, score: 3, roundDelta: 2 },
      },
    });
  };
  const rows = (host: HTMLElement) =>
    [...host.querySelectorAll("ol > li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim());
  const scoreOf = (host: HTMLElement, name: string) => rows(host).find((r) => r.includes(name))!.split(" ").at(-1);

  it("★ 직전 점수 → 점수가 더해짐 → 순위가 바뀜, 세 박자로 보여준다", async () => {
    const { default: Scoreboard } = await import("./game/Scoreboard.svelte");
    const view = stage(Scoreboard, board(), 0);

    expect(scoreOf(view.host, "보라매"), "처음에는 직전 점수").toBe("1");
    expect(rows(view.host)[0]).toContain("앨리스");
    expect(view.text(), "더해질 점수와 이유는 처음부터 보인다").toContain("라이어 승리 +2");

    view.advance(650);
    expect(scoreOf(view.host, "보라매"), "점수가 더해진다").toBe("3");
    expect(rows(view.host)[0], "자리는 아직 그대로").toContain("앨리스");

    view.advance(700);
    expect(rows(view.host)[0], "새 순위로 올라간다").toContain("보라매");
    expect(rows(view.host)[0]).toMatch(/^1 /);
    view.stop();
  });

  it("도중에 채팅이 와도 처음부터 다시 하지 않는다", async () => {
    const { default: Scoreboard } = await import("./game/Scoreboard.svelte");
    const view = stage(Scoreboard, board(), 0);
    view.advance(650);
    view.patch();
    view.advance(50);
    expect(scoreOf(view.host, "보라매")).toBe("3");
    view.advance(650);
    expect(rows(view.host)[0]).toContain("보라매");
    view.stop();
  });

  it("점수 변동이 없으면(무효 라운드) 바로 최종 모습이다", async () => {
    const { default: Scoreboard } = await import("./game/Scoreboard.svelte");
    const view = stage(Scoreboard, snapshot({ phase: "scoreboard", round: 1, roundEndReason: "voided" }), 0);
    expect(rows(view.host)).toHaveLength(4);
    view.stop();
  });
});

describe("움직임 줄이기 설정", () => {
  beforeEach(() => { vi.stubGlobal("matchMedia", () => ({ matches: true })); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("추첨은 돌리지 않고 결과를 바로 보여준다", () => {
    const view = stage(OrderReveal, snapshot({
      phase: "order-reveal", round: 1, phaseEndsAt: ORDER_REVEAL_MS, descriptionOrder: ["c", "a", "b", "d"],
    }), ORDER_REVEAL_MS);
    expect(view.text()).toContain("캐럴님부터 시작합니다");
    view.stop();
  });

  it("개표의 카운트다운(정보)은 남기고, 문장은 타이핑 없이 바로 판정으로 간다", () => {
    const view = stage(VoteReveal, snapshot({
      phase: "vote-reveal", phaseEndsAt: VOTE_REVEAL_MS + LIAR_REVEAL_MS, defendantId: "d",
      agreeCount: 3, executionConfirmed: true, defendantWasLiar: false,
    }), VOTE_REVEAL_MS + LIAR_REVEAL_MS);
    expect(view.text()).toContain("5초 후");
    view.advance(VOTE_REVEAL_MS + 100);
    expect(view.text()).toContain("아닙니다!");
    view.stop();
  });

  it("점수판은 바로 최종 순위다", async () => {
    const { default: Scoreboard } = await import("./game/Scoreboard.svelte");
    const base = snapshot();
    const view = stage(Scoreboard, snapshot({
      phase: "scoreboard", round: 2, roundWinner: "liar", revealedLiarId: "b",
      players: { ...base.players, a: { ...base.players.a!, score: 2 }, b: { ...base.players.b!, score: 3, roundDelta: 2 } },
    }), 0);
    expect(view.host.querySelector("ol > li")!.textContent).toContain("보라매");
    view.stop();
  });

  it("전환 길이는 0이 된다", async () => {
    const { dur, reducedMotion } = await import("./fx/motion.js");
    expect(reducedMotion()).toBe(true);
    expect(dur(180)).toBe(0);
  });
});

describe("라운드 시작 카드", () => {
  const check = (over: Partial<RoomSnapshot> = {}) => snapshot({
    phase: "word-check", round: 2, totalRounds: 3, roundCategory: "동물", phaseEndsAt: 60_000, ...over,
  });

  it("★ 라운드에 막 들어오면 몇 라운드인지와 주제를 먼저 보여주고, 곧 제시어 확인으로 넘어간다", async () => {
    const { default: WordCheck } = await import("./game/WordCheck.svelte");
    const view = stage(WordCheck, check(), 60_000);
    expect(view.text()).toContain("2 / 3 라운드");
    expect(view.text()).toContain("주제 동물");
    expect(view.text(), "카드가 떠 있는 동안에는 확인 버튼이 없다").not.toContain("탭하여 확인");

    view.advance(1300);
    expect(view.text()).toContain("탭하여 확인");
    expect(view.text()).not.toContain("2 / 3 라운드");
    view.stop();
  });

  it("도중에 채팅이 와도 카드가 다시 뜨지 않는다", async () => {
    const { default: WordCheck } = await import("./game/WordCheck.svelte");
    const view = stage(WordCheck, check(), 60_000);
    view.advance(1300);
    view.patch();
    view.advance(50);
    expect(view.text()).toContain("탭하여 확인");
    view.stop();
  });

  it("페이즈 도중에 들어온 사람(재접속)에게는 띄우지 않는다", async () => {
    const { default: WordCheck } = await import("./game/WordCheck.svelte");
    const view = stage(WordCheck, check(), 40_000);   // 20초가 이미 지났다
    expect(view.text()).toContain("탭하여 확인");
    view.stop();
  });

  it("무제한 매치와 바보 모드도 맞게 적는다", async () => {
    const { default: WordCheck } = await import("./game/WordCheck.svelte");
    const view = stage(WordCheck, check({ totalRounds: 0, gameMode: "fool" }), 60_000);
    expect(view.text()).toContain("2라운드");
    expect(view.text()).not.toContain("2 / 0");
    expect(view.text()).toContain("바보 모드");
    view.stop();
  });
});

describe("내 차례 알림", () => {
  it("★ 나 한 사람만 기다리는 세 경우만 알린다", async () => {
    const { myUrgentAction } = await import("./lib/turn.js");
    const order = ["b", "a", "c", "d"];
    const at = (over: Partial<RoomSnapshot>) => snapshot({ descriptionOrder: order, ...over });

    expect(myUrgentAction(at({ phase: "description", currentDescriberIndex: 1 }), "a")).toBe("describe");
    expect(myUrgentAction(at({ phase: "description", currentDescriberIndex: 0 }), "a"), "남의 차례").toBeNull();
    expect(myUrgentAction(at({ phase: "description-reveal", currentDescriberIndex: 1 }), "a"), "이미 제출했다").toBeNull();
    expect(myUrgentAction(at({ phase: "defense", defendantId: "a" }), "a")).toBe("defend");
    expect(myUrgentAction(at({ phase: "defense", defendantId: "b" }), "a")).toBeNull();
    expect(myUrgentAction(at({ phase: "liar-guess", defendantId: "a" }), "a")).toBe("guess");
    // 여럿이 함께 하는 단계는 알리지 않는다 — 늘 켜져 있으면 무뎌진다
    expect(myUrgentAction(at({ phase: "discussion" }), "a")).toBeNull();
    expect(myUrgentAction(at({ phase: "final-vote", defendantId: "b" }), "a")).toBeNull();
    expect(myUrgentAction(null, "a")).toBeNull();
  });

  it("관전자에게는 알리지 않는다", async () => {
    const { myUrgentAction } = await import("./lib/turn.js");
    const base = snapshot();
    const s = snapshot({
      phase: "description", descriptionOrder: ["e"], currentDescriberIndex: 0,
      players: { ...base.players, e: player("e", "관전자", { isSpectator: true }) },
    });
    expect(myUrgentAction(s, "e")).toBeNull();
  });

  it("한줄 설명 화면에서 내 차례를 분명히 알린다", () => {
    const mine = snapshot({ phase: "description", phaseEndsAt: 30_000, descriptionOrder: ["a", "b", "c", "d"] });
    expect(renderWith(Description, mine, { me: "a", remainingMs: 30_000 })).toContain("내 차례입니다");
    expect(renderWith(Description, mine, { me: "b", remainingMs: 30_000 })).not.toContain("내 차례입니다");
  });
});
