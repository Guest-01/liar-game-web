import { allowRate } from "../shared/rate.js";

/**
 * IP별 속도 제한 (인메모리).
 *
 * 공개 서비스에서 한 사람이 방을 무한히 만들거나 비공개 방 비밀번호를 무한히
 * 찍어 보는 것을 막는 최소한의 장치다. 정교한 방어가 아니다 — 분산된 공격은
 * 리버스 프록시나 그 앞단에서 막아야 한다.
 */
export class IpWindow {
  private readonly hits = new Map<string, number[]>();

  constructor(readonly max: number, readonly windowMs: number) {}

  /** 한 번 쓴다. 한도 안이면 true. IP를 모르면(null) 제한하지 않는다. */
  take(ip: string | null, now = Date.now()): boolean {
    if (ip === null) return true;
    let times = this.hits.get(ip);
    if (!times) this.hits.set(ip, (times = []));
    return allowRate(times, now, this.max, this.windowMs);
  }

  /** 쓰지 않고, 한도가 찼는지만 본다. */
  full(ip: string | null, now = Date.now()): boolean {
    if (ip === null) return false;
    const times = this.hits.get(ip);
    if (!times) return false;
    while (times.length > 0 && now - times[0]! >= this.windowMs) times.shift();
    return times.length >= this.max;
  }

  /** 한도와 무관하게 기록한다 (실패 횟수 세기). 목록은 max개를 넘지 않는다. */
  record(ip: string | null, now = Date.now()): void {
    if (ip === null) return;
    let times = this.hits.get(ip);
    if (!times) this.hits.set(ip, (times = []));
    times.push(now);
    while (times.length > this.max) times.shift();
  }

  /** 창이 지난 기록을 지운다. 주기적으로 부른다. */
  sweep(now = Date.now()): void {
    for (const [ip, times] of this.hits) {
      while (times.length > 0 && now - times[0]! >= this.windowMs) times.shift();
      if (times.length === 0) this.hits.delete(ip);
    }
  }

  reset(): void { this.hits.clear(); }
  get size(): number { return this.hits.size; }
}

/** 방 생성: IP당 1분에 10개 */
export const roomCreations = new IpWindow(10, 60_000);

/** 비공개 방 비밀번호: 방마다 IP당 1분에 5번 틀리면 그 창 동안 막는다 */
export const PASSWORD_FAIL_MAX = 5;
export const PASSWORD_FAIL_WINDOW_MS = 60_000;

const PRIVATE = [
  /^$/, /^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./,
  /^::1$/, /^f[cd][0-9a-f]{2}:/i, /^fe80:/i,
];

/**
 * 접속 정보에서 제한의 기준이 될 IP를 뽑는다. **모르면 null — 제한하지 않는다.**
 *
 * Colyseus는 `x-real-ip` → `x-forwarded-for` → 소켓 주소 순으로 `ip`를 채운다.
 * 프록시(Caddy) 뒤에서는 헤더에 실제 주소가 온다. 목록이면 마지막 항목이 가장
 * 가까운 프록시가 붙인 값이라 그것을 쓴다.
 *
 * 사설·루프백 주소는 null로 본다. 로컬 개발과 테스트가 제한에 걸리지 않게 하려는
 * 것이기도 하지만, 더 중요한 이유는 **프록시가 헤더를 붙이지 않는 설정 실수**다 —
 * 그때는 모든 사용자가 프록시의 사설 주소 하나로 보여, 제한이 곧 전체 장애가 된다.
 * 모를 때는 막지 않는 쪽이 안전하다.
 */
export function clientIp(ctx: { ip?: string | string[] } | undefined): string | null {
  const raw = Array.isArray(ctx?.ip) ? ctx.ip.at(-1) : ctx?.ip;
  if (typeof raw !== "string") return null;
  const ip = raw.split(",").at(-1)!.trim().replace(/^::ffff:/i, "");
  return PRIVATE.some((re) => re.test(ip)) ? null : ip;
}
