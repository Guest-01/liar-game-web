# CLAUDE.md

라이어 게임 (Word Wolf) — 온라인 멀티플레이어 웹 게임. **한국어로 응답할 것.**

---

## 현재 상태: v2.0.0 출시 (2026-09-27) — v1 대체

v2가 main에 병합되고 `v2.0.0`으로 태그됐다. 최신 태그는 **`v2.1.1`** (2026-12-22) —
운영 의존성 보안 패치(체크리스트 G14), 게임 동작은 그대로다. 그 앞의 `v2.1.0`(2026-12-01)은
코드 리뷰 반영, 연출 개선, 화면 점검 수정(I·J·K절), 방문 집계(L절).

- **v1 코드는 `v1.4.1` 태그에 있다** — 참고가 필요하면 `git show v1.4.1:<경로>`
- **배포 흐름**: `v*` 태그 푸시 → GitHub Actions가 검사 후 이미지를
  `ghcr.io/guest-01/liar-game-web:{버전}`·`:latest`로 게시 → **운영 서버 교체는
  운영자가 직접 한다** (CI/CD 밖. 저장소에 배포 스크립트가 없는 것이 맞다).
  브랜치 푸시나 main 병합으로는 이미지가 나가지 않는다.
- 되돌리기: 운영 서버에서 이미지만 이전 버전(`:2.1.0`, v1은 `:1.4.1`)으로 바꾸면 된다
  (포트 3000·환경변수 호환. 모르는 환경변수는 무시된다).
- `v`로 시작하는 태그는 무엇이든 `:latest`를 덮어쓴다 — 시험용 태그를 밀지 말 것.
- **버전 올리기**: `package.json`과 `package-lock.json`의 `version`(두 곳)을 직접 고쳐
  커밋하고 그 커밋에 `vX.Y.Z` 태그를 단다. `npm version`은 Windows에서 lockfile을
  다시 쓰므로 쓰지 않는다 (체크리스트 G4). 시작 로그의 버전이 이 값이다.

```
npm ci             # 설치는 install이 아니라 ci (아래 참조)
npm run dev        # 빈 포트를 찾아 서버+Vite를 함께 띄운다 (기본 2567)
npm test           # 전체 (약 2분)
npm run test:client  # 클라이언트만, 약 10초 — UI를 만지는 중이라면 이것만
npm run test:server  # 규칙·서버, 약 2분
npm run typecheck  # tsc --noEmit + svelte-check
npm run build      # dist/{server,shared,public}
```

테스트 중 서버 로그는 기본으로 꺼진다(`vitest.config.ts`). 실패를 파고들 때만
`LOG_LEVEL=debug npm test` 로 되살린다.

**Node는 22** (CI·Dockerfile과 같다. `.nvmrc`). 다른 메이저로도 돌아가지만
버전 차이가 의심되는 문제는 22에서 먼저 재현한다 (체크리스트 E1).

**Windows에서 `npm install <패키지>`는 lockfile을 깨뜨린다.** 리눅스 전용 선택
의존성 항목이 지워져 CI의 `npm ci`가 "not in sync"로 실패한다(2026-09-06 실제 발생).
그냥 설치할 때는 `npm ci`를 쓰고, 의존성을 추가·갱신할 때는
`docs/REGRESSION-CHECKLIST.md` G4의 대처법을 따른다. 커밋 전 `npm ci --dry-run`이
in sync인지 확인한다.

## 먼저 읽을 것

작업 전에 반드시 확인한다. 이 문서들이 정본이고, 아래 요약은 색인일 뿐이다.

| 문서 | 내용 |
|---|---|
| `docs/REQUIREMENTS.md` | **무엇을** 만드는가. 도메인 규칙, 정보 공개 3계층, 결정 기록(D1~D12) |
| `docs/ARCHITECTURE.md` | **어떻게** 만드는가. 스택, 저장소 구조, 상태 모델, 페이즈 머신 |
| `docs/REGRESSION-CHECKLIST.md` | **다시 만들면 안 되는 버그.** v1에서 이미 고친 것 + Colyseus 함정 |
| `docs/V1-TEST-CASES.md` | v1 테스트 130건. 이식/변경/폐기로 분류하며 진행 |
| `docs/spikes/colyseus/FINDINGS.md` | Colyseus 채택 근거와 실측치 |

## 스택 (확정)

```
서버      Node 22 · TypeScript strict · ESM
          @colyseus/core 0.17.50 (정확 고정) · @colyseus/ws-transport · Express 5
클라이언트 Svelte 5 · Vite 8 · @colyseus/sdk 0.17.43 (정확 고정)
스타일    Tailwind 4
테스트    Vitest · @colyseus/testing
배포      단일 Docker 이미지 · DB 없음 · 인메모리
```

**버전은 캐럿/틸드 없이 정확 고정한다.** Colyseus 생태계가 파괴적 변경과
파손된 배포를 낸 전례가 있다 (`REGRESSION-CHECKLIST.md` G절). 묶음 패키지 `colyseus`는
쓰지 않는다 — 안 쓰는 Redis·인증·모니터링을 끌고 오고, import만으로 `.env`를 읽는다 (G14).

## 저장소 구조

**서버 + SPA의 "이중 구조"가 아니라, 하나의 앱에 컴파일 타깃이 둘이다.**
배포 산출물이 하나이고 서버가 클라이언트를 같은 오리진에서 서빙한다.
그래서 모노레포(npm workspaces)를 쓰지 않는다.

```
shared/   프레임워크 의존 0. 서버·클라 양쪽에 컴파일됨
server/   tsc → dist/server
client/   vite → dist/public
public/   Vite publicDir (favicon, robots, sitemap)
docs/     설계 문서
```

- **ESM 전면 통일** (`"type": "module"`, `module: NodeNext`)
- **alias 없이 상대 경로 + `.js` 확장자**: `import { x } from "../shared/rules.js"`
  tsc와 Vite 양쪽이 설정 없이 처리한다. `paths`/`tsc-alias`를 도입하지 말 것.
- `shared/`는 어떤 프레임워크도 import하지 않는다 (`zod`만 예외).

## 절대 어기면 안 되는 것

1. **정보 은닉**: 라운드 진행 중 라이어 정체와 타인의 제시어는
   해당 뷰어에게 전송되는 **바이트에 존재해서도 안 된다.**
   관전자는 제시어를 일절 보지 못한다. StateView를 만지는 코드는
   `server/rooms/projection.ts` 하나뿐이어야 한다.
   → 바이트 수준 테스트가 **배포 게이트**다.

2. **서버 권위**: 모든 페이즈 전이는 서버가 결정한다.
   클라이언트가 타임아웃을 알려주는 구조를 만들지 말 것 (v1 최대 결함).

3. **URL 불변**: `/`, `/create`, `/room/:id` — 이미 공유된 링크가 있다.

4. **입력 처리**: 검증은 저장 시, 이스케이프는 렌더 시.
   서버에서 HTML 엔티티 인코딩을 하지 말 것 (v1의 이중 이스케이프 버그).

5. **시간 전달**: 절대 시각이 아니라 **상대 시간(`remainingMs`)** 을 보낸다.

## 자주 밟는 함정 (전체는 체크리스트 G절)

- `onLeave(client, code)` — 0.17에서 두 번째 인자가 `boolean`이 아니라 **close code**다.
  `code === 4000`이 정상 퇴장. `if (consented)`로 쓰면 **컴파일은 되고 재접속이 영영 안 된다.**
- `Room<{ state: S }>` — 0.16의 `Room<S>`가 아니다.
- `StateView`는 `@colyseus/schema`에서 import (`@colyseus/core` 아님).
- `Delayed.pause()`는 중첩 카운트를 하지 않는다 — 끊긴 인원 수를 직접 세야 한다.
- `tsx`/`vite`는 타입을 검사하지 않는다. **`tsc --noEmit`을 반드시 돌릴 것.**

## 마일스톤

| | 범위 |
|---|---|
| ~~M1~~ ✅ | 방 생성·참가·대기실·1라운드 완주 (관전·점수·연출 없이) |
| ~~M2~~ ✅ | 재접속(30초 유예) + 일시정지 + 라이어 이탈 차등 |
| ~~M3~~ ✅ | 관전 (정원 불변식 + 자동 승격 + 읽기 전용) |
| ~~M4~~ ✅ | 연속 라운드 + 누적 점수 + 순위 |
| ~~M5~~ ✅ | 연출 (순서 추첨·설명 타이핑·개표·라이어 공개·지목 펄스) |
| ~~M6~~ ✅ | 스모크 테스트 2계층 · 피드백 · OG 이미지 · CI |
| ~~M7~~ ✅ | 실제 플레이 검증 → v1 대체 (`v2.0.0` 태그, 2026-09-27) |

전부 만들고 통합하지 않는다. 각 마일스톤 끝에서 실제로 플레이 가능해야 한다.

## 이식된 자산

v1에서 가져온 것. 코드가 아니라 **콘텐츠**이므로 함부로 줄이거나 바꾸지 말 것.

- `shared/words.ts` — 6카테고리 × 30단어 = 180단어
- `shared/nicknames.ts` — 형용사 20 × 명사 20
- `client/app.css` — 테마 색상 + 연출 키프레임 (쓰이지 않던 v1 정의 4종은 2026-11-22에 지웠다)
- `public/` — favicon, robots, sitemap

## ⚠️ 로컬에서 서버를 띄울 때

**프로젝트 루트에 실제 웹훅이 담긴 `.env`가 있는 환경**에서는
`npm run dev`(`--env-file-if-exists=.env`)가 그 값을 읽는다. 테스트도 읽는다
(`@colyseus/testing`이 쓰는 `@colyseus/tools`가 import만으로 `.env`를 불러온다 — 체크리스트 G14).
그러면 **실제 `DISCORD_WEBHOOK_URL`이 들어가서** `/api/feedback` 을 찔러보면
운영자의 실제 Discord 채널로 메시지가 나간다. `.env`가 없는 환경이라면 해당
없다 — 서버 시작 로그에 "피드백 비활성"이 찍히는지로 확인한다.

빌드한 서버(`npm start`·Docker 이미지)는 `.env`를 스스로 읽지 않는다. 값은 환경 변수로
넘긴다 (`docker run --env-file`, compose의 `env_file`).

수동으로 피드백을 시험할 때는 웹훅을 비워라:

```
DISCORD_WEBHOOK_URL= NODE_ENV=production node dist/server/index.js
```

자동화 테스트(`server/feedback.test.ts`)는 `fetch`를 가로채므로 안전하다.

### 방문 집계 (GoatCounter)

`GOATCOUNTER_CODE`(사이트 코드)가 있고 `NODE_ENV=production`일 때만 서버가 스크립트
태그를 싣는다 (`server/shell.ts`). 시작 로그에 "방문 집계 활성/비활성"이 찍힌다.
`npm run dev`는 Vite가 셸을 내보내므로 값이 있어도 싣지 않고, E2E·UI 캡처는 값을 비운다.
localhost에서는 스크립트가 스스로 세지 않는다.

**방 ID와 방 이름은 집계로 나가면 안 된다** (체크리스트 L절). 스크립트의 기본 동작은
주소와 페이지 제목을 그대로 보내므로 자동 집계를 끄고(`no_onload`),
`client/lib/analytics.ts`가 화면 종류별 고정 값(`/`·`/create`·`/room`)만 보낸다.
집계할 것을 늘릴 때도 이 파일에서만 한다. 스크립트는 버전을 고정하고 무결성 해시를
건다 — 버전을 올리면 파일을 받아 해시를 직접 계산한다.

## 테스트 구성

**자동화(`npm test`·CI)는 브라우저를 쓰지 않는다.** 클라이언트 쪽은 10초 안에
끝나고, 시간의 대부분은 실제 방을 수백 개 만드는 서버 룸 테스트다.

| 파일 | 잡는 것 | 시간 |
|---|---|---|
| `shared/rules.test.ts` | 게임 규칙 (프레임워크 무관 순수 함수) | — |
| `server/rooms/*.test.ts` | 룸 통합 · **정보 은닉 바이트 검증(배포 게이트)** · 이탈(`departure`) · 멈춤 방지(`stall`) · 악용 방지(`abuse`) | 약 2분 |
| `server/lobby.test.ts` | 방 요약 조회(`/api/rooms/:id`) · 링크 미리보기 OG·이스케이프 · 방문 집계 태그 | — |
| `client/smoke.test.ts` | 모든 화면 렌더 + **화면에 새는 정보** | 약 2초 |
| `client/integration.test.ts` | **실 Colyseus 서버 + 실 WebSocket + Svelte 반응성** · 소켓 끊김→SDK 자동 재접속→복귀 · 초대 링크 입장 화면 | 약 8초 |
| `client/fx.test.ts` | 연출 — 가짜 시계로 시간을 돌리며 **도중에 채팅이 와도 다시 시작되지 않는지**, 추첨 착지, 화면 튐 | — |
| `client/analytics.test.ts` | 방문 집계로 **방 ID·방 이름이 나가지 않는지** | — |
| `client/conventions.test.ts` | 룬 파일 규약 (G12) | — |

`integration.test.ts`가 핵심이다 — 브라우저 없이 "다른 참가자가 들어오면
내 화면이 스스로 갱신되는지"까지 확인한다. Node 22에 전역 `WebSocket`이 있어
SDK가 그대로 붙는다.

### E2E (Playwright) — **수동 전용**

CI와 배포 파이프라인에서 **의도적으로 뺐다.** UI를 크게 손봤을 때 손으로 돌린다.

```
npm run test:e2e     # 빌드 포함 약 1분, 테스트 자체는 30초 (11건)
```

**브라우저를 내려받지 않는다.** `channel: "msedge"`로 로컬에 이미 있는 Edge를
쓴다 (Playwright MCP도 같은 것을 쓴다). Playwright 전용 chromium은 697MB다.
Edge가 없는 환경(WSL 등)에서는 `npx playwright install chromium` 후
`playwright.config.ts`의 channel 줄을 지운다.

**2026-08-20 첫 실행에서 5건 중 3건이 깨졌고, 그중 하나는 진짜 결함이었다.**
방을 만든 직후 `/room/:id` 로 넘어가면서 **자기 자신에게 재접속**해
서버가 소켓을 끊었다 다시 붙이고 있었다 (채팅에 "접속이 끊겼습니다"가 남았다).

여기서 배울 것: **화면 전환은 브라우저에서만 일어난다.** 컴포넌트를 개별
마운트하는 1계층은 `$effect`가 도는 라우팅 경로를 통과하지 않고, 서버 테스트는
클라 라우팅을 모른다. CSS·클릭 가능 여부만 Playwright의 몫인 게 아니다.

### UI 캡처 — 레이아웃을 손봤을 때

```
npm run build
npm run ui:shots                                   # 화면 크기 5 × 시나리오 2, 10~20분
npm run ui:shots -- --sizes 360x640 --scenarios max   # 한 조합만
```

봇을 직접 조종해 단계마다 멈춰 세우고, 모든 화면을 찍으면서 가로 넘침·가려진 버튼·
작은 터치 영역·잘린 글자를 함께 잰다 (`ui-review/shots/<조합>/index.json`).
결과 폴더 `ui-review/`는 git에 올리지 않는다. **레이아웃은 내용이 가장 길고(10명·10자
닉네임·100자 설명) 화면이 가장 좁을 때(360px) 깨진다** — `max` 시나리오가 그 조합이다.
화면 키보드와 iOS Safari 고유 동작은 이 방법으로 볼 수 없다.

### 봇 하니스 — 실제 플레이 검증용

```
npm run dev
npm run bots -- --room <방ID>            # 사람이 만든 방에 봇 3명
npm run bots -- --create --auto-start    # 봇 4명이 알아서 완주
npm run bots -- --help
```

**혼자서 창 4개를 조작하는 것은 불가능하다.** 창 전환 한 번에 약 10초가 들어서
15초짜리 페이즈(변론·최종투표·정답)를 놓친다. 실제로 Playwright로 4탭을 몰아본
결과 세 페이즈를 전부 서버 자동 진행으로 넘겼다. 봇을 붙이면 **사람은 창 하나만**
보면 되므로 연출 타이밍을 자기 페이스로 확인할 수 있다.

봇은 매 스냅샷마다 **불변식을 검사한다.** 타인의 제시어·라이어 여부가 보이거나
정원·기회 상한이 깨지면 그 자리에서 죽는다. 서버 테스트가 정해진 시나리오를
훑는다면, 이쪽은 굴러가는 아무 게임에서나 계속 본다.

봇은 자기 단어를 말하지 않는다(중립 문구 풀). 시민 봇이 단어를 흘리면 사람이
하는 게임이 망가지고, 라이어 봇만 말투가 다르면 정체가 드러나기 때문이다.

## 연출은 "흐른 시간"으로 그린다

연출을 `$effect` 안에서 타이머로 이어 붙이지 말 것. effect가 스냅샷을 읽으면 채팅 한
줄에도 처음부터 다시 돈다 — 개표 카운트다운이 되돌아가고 추첨이 다시 돌았다
(체크리스트 J절). **봇은 채팅을 하지 않으므로 봇으로는 이 문제가 보이지 않는다.**

- `client/fx/phaseClock.svelte.ts`의 `phaseElapsed(총길이)`로 흐른 시간을 받고,
  화면은 그 시각의 순수 함수로 그린다. 재접속·느린 기기에서도 결말이 제때 온다.
- 새 연출에는 "도중에 `game.snapshot`을 갈아 끼워도 이어지는가" 테스트를 붙인다 (`client/fx.test.ts`).
- 숨길 때는 자리를 남긴다 (`invisible`). `{#if}`로 빼면 아래가 밀린다.
- 전환 길이는 `client/fx/motion.ts`의 `dur()`로 준다 (움직임 줄이기 대응).
- 내장 브라우저로 위치를 잴 때는 화면 크기부터 지정한다 (가려진 패널은 0×0이다).

## 사람이 나가거나 자리를 비우는 순간을 먼저 의심할 것

2026-11-22 코드 리뷰에서 재현한 버그는 전부 여기서 나왔다 (체크리스트 A3·I절).
정상 흐름은 테스트가 촘촘하지만, 이탈·방치·강퇴가 끼면 구멍이 있었다.

- 새 페이즈나 대기 화면을 만들면 **"한 명이 탭만 열어 두고 사라지면?"** 을 답한다.
  사람의 입력만 기다리는 곳에는 상한이나 다른 사람이 풀 수단이 있어야 한다.
- 배열과 인덱스를 같이 들고 있으면 **항목이 빠질 때 둘을 한 곳에서** 고친다
  (`pruneDescriptionOrder`).
- 라운드 밖(결과·점수판)의 이탈은 무효 처리를 타지 않는다. 다음 단계 진입 조건을 다시 본다.
- 서버가 접속을 닫는 경로를 만들면 close code와 클라이언트 안내를 같이 정한다.
- 무작위 값이 단언에 닿는 테스트는 값을 고정하거나 걸러낸다.

## 출시 후 남은 일

- **실제 플레이 검증은 계속** — `npm run bots -- --room <ID>` 로 봇 3명을 붙이고 창 하나로
  플레이한다. 연출 타이밍이 손에 맞는지는 눈으로만 안다 (봇으로도 대신할 수 없다)
- `docs/REGRESSION-CHECKLIST.md` 남은 항목 — B3(페이지 전환 반복 시 서버 연결 수 불변)을
  브라우저로 확인, H4의 모바일 Safari 백그라운드 복귀 실기기 확인.
  C4(출처 제한)는 2026-09-27에 보류로 결정했다
- 운영 교체 후 카카오톡 미리보기가 예전 카드로 보이면 카카오 공유 디버거에서 캐시를 지운다
- Dockerfile을 고치면 로컬 이미지로 확인한다 — `docker build` 후 `docker ps`에 `(healthy)`가
  뜨는지, `docker exec <이름> id`가 node인지. (2026-11-22에 `USER node`·`HEALTHCHECK`를
  이렇게 확인했다. 테스트와 CI는 이미지를 실행해 보지 않는다.)
- 알려진 공백: 신고·음소거·금칙어 없음, 라운드 중 플레이어 강퇴 불가, 클라이언트 오류 수집 없음,
  WebSocket 출처 제한 없음(C4 보류)
