# 추천/즐겨찾기 분리 + 인기차트 리뉴얼

- 날짜: 2026-11-21 (종호님 요청)
- 대상: `C:/my_apps/BMStube` — `artifacts/rhythm-game`(프론트) · `artifacts/api-server`(API)
- 라이브: `https://sing.tail8e6e1a.ts.net` (로컬 8080)

## 1. 목표 (종호님 요청 원문 요지)

1. **추천 ↔ 즐겨찾기 분리** — 지금은 버튼 하나가 둘을 같이 처리해서 뭘 하는지 아무도 모른다.
2. **추천 = 곡마다 하루 1회**, 플레이한 곡만. 이미 누른 날 다시 누르면 → **"추천은 하루 한 번만 가능합니다"** 팝업.
3. **즐겨찾기 = 플레이리스트·리절트 둘 다**에서 가능, **한 번 더 누르면 해제**(해제 확인 팝업).
4. **추천 취소 불가** — 누르면 그날은 고정(하루 1회 원칙).
5. **안내 말풍선** — "이 버튼을 누르면 인기곡으로 등록됩니다" 오버랩이 리절트에서 **하루 1회**, 3초 뒤 자동으로 사라짐.

## 2. 확정 사항 (2026-11-21 질의응답)

| # | 항목 | 결정 |
|---|---|---|
| ① | 추천 하루 1회 범위 | **곡마다 하루 1회** (곡 A·B·C 각각 그날 1번씩 가능) |
| ② | 버튼 아이콘/라벨 | **추천 = 🔥 '추천'** · **즐겨찾기 = ⭐ '즐겨찾기'** |
| ③ | 즐겨찾기 해제 | **확인 팝업**("즐겨찾기를 해제할까요?" 예/아니오) — 종호님 무응답 → 추천안으로 **가정**(구현 전 재확인) |
| ④ | 추천 되돌리기 | **불가** — 누르면 그날 고정 |
| ⑤ | 말풍선 | **리절트에서 하루 1회**, 3초 뒤 자동 사라짐 |

## 3. 현재 상태 (정찰 결과)

### 프론트
- `pages/ResultPage.tsx` — 버튼 **1개**(`data-testid="recommend-button"`), 라벨 `즐겨찾기 추가`, 실동작은 `handleRecommend()` → `toggleRecommend()`(서버 좋아요 + 로컬 즐겨찾기 동시).
  - `fav`(즐겨찾기 여부)·`likeCount`(이번 주 N명) 상태 사용. `communityChartId` 있을 때만 노출.
- `utils/favorites.ts` — `toggleRecommend(item)`: 담으면 `POST /charts/:id/like`, 해제하면 `POST /charts/:id/unlike`. 로컬 `keybeat_liked_charts`(Set) 로 "이미 보냄" 기록.
- `components/PlaylistView.tsx` — 담기/빼기 토글(로컬 즐겨찾기만, 서버 카운트 없음).
- `store/configStore.ts` — `favorites: FavoriteItem[]`, `addFavorite`/`removeFavorite`/`favKeyOf`/`isSameFavorite`.
- 홈(`MenuPage.tsx`) — 히어로 "랜덤 추천"(=무작위 곡 뽑기) + **주간 랭킹** 섹션(= 인기차트). 카드에는 즐겨찾기/추천 버튼 없음.
- `i18n/dict.core.ts` 등에 기존 문구(`추천 완료`·`추천 중...`·`채보 추천하기`·`즐겨찾기 추가`…) 존재.

### 서버 (`routes/charts.ts`)
- `POST /charts/:id/like` — ① `hasInteraction("play", ip, id)` 없으면 `counted:false, reason:"play_required"` ② `bumpOncePerDay("like", ip, id, dayKey)` 실패 시 `counted:false, alreadyCounted:true` ③ 통과 시 주간 likes +1.
- `POST /charts/:id/unlike` — `clearInteraction("like", …)` + 주간 likes −1 → **같은 날 다시 추천 가능하게 만들어 '하루 1회'를 깨는 원인**.
- `POST /charts/:id/play` — `bumpOncePerDay("play", ip, id, dayKey)` → 주간 plays +1.
- 주간 랭킹 점수 = `weeklyLikes × WEEKLY_LIKE_WEIGHT(5) + weeklyPlays × (신곡이면 2, 아니면 1)` (`compareWeeklyRank`).

### 핵심 문제
- 추천(서버 좋아요)과 즐겨찾기(로컬)가 **버튼 하나에 얽혀** 있어 "추천 = 인기차트 등록"이라는 사실이 전달되지 않는다.
- `/unlike` 가 그날 like 기록을 지워 **하루 1회 규칙이 실효 없음**.

## 4. 변경 설계

### 4-A. 서버 — 추천은 곡마다 하루 1회, 되돌리기 없음
`artifacts/api-server/src/routes/charts.ts`
1. `POST /charts/:id/like` 의 `alreadyCounted:true` 응답에 **`reason:"already_today"`** 를 추가(앱이 팝업 문구를 띄우도록).
   - 유지: `play_required` 게이트, `bumpOncePerDay("like", ip, id, dayKey)`.
2. `POST /charts/:id/unlike` — **앱에서 더 이상 호출하지 않는다**(추천 되돌리기 불가). 엔드포인트는 하위호환용으로 남기되, 주간 카운트를 되돌리지 않도록 **`clearInteraction` 만 하고 decrement 는 제거**하는 안으로 정리(§리스크 참고).
   - ⚠️ 과거처럼 같은 날 재추천을 허용하면 안 되므로 `unlike` 후에도 `bumpOncePerDay` 기록은 **지우지 않는다**.
3. `/charts/:id/play` 변경 없음.
4. 랭킹 공식(`compareWeeklyRank`) 변경 없음 — 추천 가중치가 이미 높아 "추천 눌러야 인기차트에 오른다"는 안내와 일치.
5. (선택) 목록 응답에 `myLikedToday` 는 IP 기반이라 어려움 → **로컬 localStorage 를 1차 판정, 서버 `already_today` 를 백스톱**으로 사용.

### 4-B. 프론트 — 버튼 2개 분리
`pages/ResultPage.tsx`
- 기존 단일 `recommend-button` 을 **두 버튼**으로 분리:
  - **🔥 추천** (`data-testid="like-button"`) — `handleLike()`
    - 클릭 시: 아직 그날 안 눌렀으면 `POST /like` → `counted` 면 🔥 채워진 상태 + "추천 완료! 인기차트에 올랐어요" 토스트.
    - 이미 눌렀으면(로컬 `keybeat_liked_day` 에 `chartId@YYYYMMDD` 있음) → **팝업**: "추천은 하루 한 번만 가능합니다".
    - 서버가 `play_required` 면 → 기존처럼 "플레이한 뒤에 추천이 반영돼요" 토스트.
  - **⭐ 즐겨찾기** (`data-testid="favorite-button"`) — `handleFavorite()`
    - 토글. 담을 땐 즉시, **해제할 땐 확인 팝업**(예/아니오) → 예일 때만 `removeFavorite`.
- 말풍선 오버랩(§4-D).
- 메이킹 모드(`makingMode`)에서는 기존처럼 두 버튼 모두 숨김.

`utils/favorites.ts`
- `toggleRecommend()` 를 둘로 쪼갠다:
  - `likeChart(chartId)` → `POST /charts/:id/like` 만. 로컬 `keybeat_liked_charts` + **`keybeat_liked_day`(chartId→날짜)** 기록.
  - `isLikedToday(chartId)` → 로컬 날짜 기록 확인(팝업 판정 1차).
  - `toggleFavorite(item)` 는 기존 그대로 사용(해제 확인은 UI 층에서).
- `unmarkLiked`/`unlike` 호출 제거.

`components/PlaylistView.tsx`
- 담기/빼기 유지하되 **해제(빼기) 시 확인 팝업** 동일 적용(공용 `ConfirmDialog`).

`store/configStore.ts` — 변경 없음(로컬 즐겨찾기는 그대로).

`i18n/dict.core.ts`(및 필요 시 `dict.mods.ts`)
- 신규 문구: `추천`(🔥) · `즐겨찾기`(⭐) · `추천은 하루 한 번만 가능합니다` · `즐겨찾기를 해제할까요?` · `해제` · `취소` · `추천 완료! 인기차트에 올랐어요` · `이 버튼을 누르면 인기곡으로 등록됩니다`.

### 4-C. 공용 확인 팝업
- `components/ui/alert-dialog.tsx`(shadcn, 이미 존재) 를 쓰거나, 앱 톤(플럼/핑크)에 맞춘 경량 `ConfirmDialog` 컴포넌트를 `components/` 에 추가.
- 용도: ① 즐겨찾기 해제 ② 추천 하루 1회 초과.

### 4-D. 안내 말풍선 (🔥추천 버튼 위에 화살표 붙은 오버랩)
- 리절트 진입(`ready`) 후, **그날 처음**이면(로컬 `keybeat_rec_tip_day !== today`) 말풍선 표시.
  - 문구: **"이 버튼을 누르면 인기곡으로 등록됩니다"**
  - 위치: 🔥추천 버튼 위, 버튼을 가리키는 꼬리. `pointer-events:none`.
  - **3초 뒤 자동 사라짐** + 그날 날짜 기록(`keybeat_rec_tip_day`).
  - 하루 1회(곡 무관) — §2 ⑤.
- 애니메이션: 페이드 인/아웃(과하지 않게 · 그라디언트 배지 금지 톤 준수).

## 5. 변경 파일 요약

| 파일 | 변경 |
|---|---|
| `api-server/src/routes/charts.ts` | `/like` 에 `reason:"already_today"` · `/unlike` decrement 제거 |
| `rhythm-game/src/pages/ResultPage.tsx` | 버튼 2개 분리 · 팝업 2종 · 말풍선 |
| `rhythm-game/src/utils/favorites.ts` | `likeChart`/`isLikedToday` 분리, `unlike` 호출 제거 |
| `rhythm-game/src/components/PlaylistView.tsx` | 해제 확인 팝업 |
| `rhythm-game/src/components/ConfirmDialog.tsx` (신규) | 공용 예/아니오 팝업 |
| `rhythm-game/src/i18n/dict.core.ts` | 신규 문구 |

## 6. 반영(라이브) 절차

1. 프론트: `pnpm --filter @workspace/rhythm-game run build` → **정적 서빙이라 재시작 불필요**.
2. API: `cd artifacts/api-server && node ./build.mjs` → **node(dist) 재시작 필요**(게임 수 초 다운) → **종호님 승인 필요**.
3. 검증 전 임시 인스턴스: `PORT=8099 node ./dist/index.mjs` 로 `/api/healthz` 확인 후 kill.

## 7. 검증 체크리스트

- [ ] 리절트에 🔥추천 · ⭐즐겨찾기 **두 버튼**이 보인다(라벨·아이콘 확정대로).
- [ ] 플레이 **전** 추천 → "플레이한 뒤에 추천이 반영돼요" 토스트, 카운트 안 됨.
- [ ] 플레이 **후** 추천 → 카운트 +1, "인기차트에 올랐어요" 안내.
- [ ] 같은 날 같은 곡 재추천 → **"추천은 하루 한 번만 가능합니다"** 팝업, 카운트 그대로.
- [ ] 다른 곡은 그날에도 추천 가능(곡마다 1회).
- [ ] 즐겨찾기 담기 → 즉시 담김. 다시 누르면 **"즐겨찾기를 해제할까요?"** 팝업 → 아니오면 유지, 예면 해제.
- [ ] 플레이리스트에서도 해제 시 같은 팝업.
- [ ] 리절트 첫 진입(그날 처음)에 말풍선이 🔥추천 위에 뜨고 3초 뒤 사라짐, 같은 날 다시 안 뜸.
- [ ] 추천한 곡이 홈 **주간 랭킹(인기차트)** 순위에 반영되는지(추천 가중치 ×5).
- [ ] JS 에러 0 · 기존 즐겨찾기 데이터 마이그레이션 정상.

## 8. 리스크 / 열린 항목

- **③ 즐겨찾기 해제 팝업**: 종호님 무응답 → **확인 팝업으로 가정**. 구현 전 재확인.
- `/unlike` 하위호환: 앱이 더는 호출하지 않으므로 decrement 를 없애면 예전 클라이언트가 깨질 수 있음 → **엔드포인트는 남기고 로그만** 남기는 안도 가능. 라이브 사용자가 거의 없으므로 decrement 제거 권장.
- 홈 섹션명 `주간 랭킹` → `인기차트` 로 바꿀지는 **미정**(요청 범위 밖) → 종호님 확인 시 반영.
- 히어로 "랜덤 추천"(무작위 곡)과 새 "🔥추천"(인기 등록)은 개념이 다름 → 라벨 혼동 없게 🔥아이콘 + '인기차트 등록' 보조문구 유지.
- 로컬 판정(`keybeat_liked_day`)을 지우면 같은 날 재추천이 가능해짐 → 서버 `already_today` 백스톱이 막아준다(팝업은 서버 사유 우선).
