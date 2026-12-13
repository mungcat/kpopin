# K-pop'in 메인 리뉴얼 구현 계획 (하단 네비 · 플레이리스트 · 콤보 랭킹 · 쉐어 보전)

> **For Hermes:** 이 계획은 `subagent-driven-development` 스킬로 태스크 단위 실행 가능(태스크마다 스펙 리뷰 → 코드 리뷰).

**Goal:** 메인 화면에 카카오톡/인스타식 **하단 고정 네비(홈/플레이리스트/랭킹)** 를 넣고, **추천=즐겨찾기 통합**, **플레이리스트(즐겨찾기+검색+아티스트 추천)**, **세션 최고 콤보 탑10 랭킹 + 등록 화면(짜잔 애니메이션)**, **쉐어 시 콤보 보전(1회 한정)** 을 붙인다.

**Architecture:** 프런트는 단일 페이지 + `viewMode` 상태 전환 구조를 유지한 채 탭 2개를 추가한다. 랭킹은 로그인이 없으므로 **익명 기기ID(`bmstube_vid`) 해시** 를 키로 하는 **새 `scores` 테이블 + 3개 API** 로 구현한다. 콤보 보전은 **서버 상태 없이** 세션스토리지 `복원권` 플래그로 처리한다(베타 단계 단순화).

**Tech Stack:** React 19 + Vite + Tailwind v4 + zustand · Express + Node24 `node:sqlite` · 기존 CDP 하네스(`bms-*-verify.mjs`)

---

## 1. 확정된 결정 (2026-10-24 사용자 답변)
| 항목 | 결정 |
|---|---|
| 랭킹 기준 | **세션 최고 콤보 · 전곡 통합 하나의 랭킹**(탑10) |
| 등록화면 타이밍 | **곡이 끝나 리절트로 넘어가기 직전**. 콤보 끊김은 '등록 자격' 조건 중 하나일 뿐 |
| 쉐어 보전 발동 | **미스 횟수와 무관하게 항상 제안** |
| 쉐어 보전 발동 (2차 확정) | **이번 곡에서 미스로 콤보가 끊긴 판에만** 제안 (미스 횟수는 무관 — 1회든 여러 번이든). 콤보가 안 끊긴 판(무결주행)은 제안 없음 |
| 복원 지점 · 횟수 | **끊긴 콤보의 시작값(=이번 곡에 이월해 들어온 콤보, 예: 900)으로 복원 · 세션당 1회** |
| 복원권 지급/재지급 (3차 확정) | **세션당 1회 = `sessionStorage` 플래그만 사용.** F5 새로고침은 sessionStorage 가 유지되므로 **재지급 아님** ✓ · **탭을 닫고 새로 열면 새 세션 = 그날에도 다시 1회 가능**(사용자 확정) |
| 로컬 일자 잠금 | **넣지 않는다** — localStorage 일자 플래그 계획은 폐기(사용자가 세션 리셋 허용을 선택) |
| 다음 곡에서 | 쉐어 버튼은 그대로 있지만 **보전 제안은 뜨지 않는다**(세션에서 이미 1회 사용) |
| 금칙어/링크 | 랭킹 코멘트에 **금칙어 치환 + URL/링크 자동 제거** (사용자 확정) |
| 추천 통합 | **추천 버튼 = 서버 좋아요 + 내 즐겨찾기 동시 등록**. 해제는 즐겨찾기만(서버 카운트 유지) |

## 2. 가정 — 다르면 알려주세요 (계획은 이 가정으로 작성)
- **A1.(확정·상세)** 플레이리스트 탭 = **하나의 즐겨찾기 리스트**(이름 붙인 다중 리스트 아님) + 다음 구조:
  - **최근 즐겨찾기 5개**만 홈/탭 첫 화면에 노출 → **`더보기` → 전체 리스트(뎁스)** · 뎁스에는 **뒤로가기** (리스트가 길어져도 스크롤 부담 없게)
  - **인기 아티스트** 섹션(확정) = **서버 데이터 집계 — 플레이+추천 합계가 많은 아티스트 순** → 아티스트 탭 시 **그 아티스트 곡만 모아 보기 + 바로 플레이**
  - **검색**: 아티스트명 또는 곡명으로 찾기 → 결과에서 **즐겨찾기 담기/빼기** + 플레이
  - 플레이 가능 대상(확정) = **즐겨찾기 곡 + 검색/아티스트에서 담은 곡 모두 바로 플레이**
- **A2.(확정)** 기존 **주간 랭킹(추천수→플레이수→최신)** 섹션은 홈에 **그대로 유지**, 새 **콤보 탑10은 랭킹 탭**에 둔다 — 사용자: "컨텐츠의 인기와 게임의 점수 랭킹은 별개임"
- **A3.(확정)** 하단 네비는 **홈/플레이리스트/랭킹 3탭**, **설정(⚙)·+곡추가·에디터는 지금처럼 상단 헤더** 유지.
- **A4.(확정)** 복원값 = **그 곡을 시작할 때의 이월 콤보**(예: 900). "1011에서 끊김"의 900은 '그 streak의 시작값'으로 해석.
- **A5.(확정)** 랭킹 등록은 **기기(vid)당 1행, 최고 콤보만 갱신**(같은 기기로 더 높은 기록이면 덮어씀).

## 3. 현재 코드 지도 (2026-10-24 실측)
| 파일 | 역할 / 손댈 지점 |
|---|---|
| `artifacts/rhythm-game/src/pages/MenuPage.tsx` (1,419줄) | `viewMode:"home"\|"weekly-top"\|"latest"\|"my-charts"` · 홈 섹션(히어로 936 / 즐겨찾기 1022 / 내 채보 / 최신 / 주간랭킹 1176 / 직접입력 1231) · 헤더 `quick-add-button`·`settings-button`(877~898) |
| `src/pages/ResultPage.tsx` (782줄) | `handleLike`(354) `handleShare`(368) `session-line`(452) `autonext-panel`(578) `next-song-button`(756) · 세션 집계 `addSessionPlay(score, combo, maxCombo)`(194) |
| `src/pages/GamePage.tsx` | 플레이 화면(하단 네비 숨김 대상 아님 — MenuPage 미렌더라 자동) |
| `src/store/configStore.ts` (130줄) | `favorites: string[]` **최대 12개**(`slice(0,12)`, line 73) · `addFavorite/removeFavorite` |
| `src/store/gameStore.ts` (719줄) | `combo`·`maxCombo`(64~65) · `setCarryCombo`(128) · 판정/피버 · `resetGame`(230) |
| `src/utils/autoNext.ts` (313줄) | `SessionStats{plays,score,carryCombo,totalCombo,bestCombo,bestScore,scores[12]}` · 키: `bmstube_session`(sessionStorage)·`bmstube_play_history`·`bmstube_bad_charts` · `buildNextPool/pickNextCommunityChart/getSessionStats/addSessionPlay/resetSessionStats` |
| `src/utils/visit.ts` | 익명 기기ID `bmstube_vid`(랭킹 제출 키로 재사용) |
| `src/utils/api.ts` | `apiFetch`(초대코드·Accept-Language 자동) |
| `src/i18n/dict.core.ts`·`dict.mods.ts`·`dict.editor.ts` | 문구 추가(키=한국어 원문) |
| `lib/db/src/index.ts` (295줄) | `ensureSchema()`(38) — charts/interactions/visits · `incrementCounter`(249) · `bumpOncePerDay`(283)·`hashVid`(105)·`kstDay`(100) |
| `artifacts/api-server/src/routes/charts.ts` | 라우트: `/visit` `/stats/dau` `/charts` `/charts/top` `/charts/:id/chart` `/og-image` `/share` · `compareWeeklyRank`(174) |

**없는 것(신규 필요):** 서버 점수/콤보 테이블·API, 하단 네비, 플레이리스트 화면, 랭킹 등록 화면, 복원권.

---

## Phase 0 — 서버 기반 (새 테이블 + API)

### Task 0-1: `scores` 테이블 추가
**Files:** `lib/db/src/index.ts` (`ensureSchema()` 안, visits 테이블 뒤)
```sql
CREATE TABLE IF NOT EXISTS scores (
  vid        TEXT PRIMARY KEY,   -- sha256(기기ID+salt) 앞 32자 (원본 저장 안 함)
  nickname   TEXT NOT NULL,
  comment    TEXT NOT NULL DEFAULT '',
  combo      INTEGER NOT NULL,
  score      INTEGER NOT NULL DEFAULT 0,
  accuracy   REAL    NOT NULL DEFAULT 0,
  chart_id   TEXT,
  video_id   TEXT,
  day        TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scores_combo_idx ON scores (combo DESC, updated_at ASC);
```
**검증:** `curl /api/healthz` → charts 수 유지 + `sqlite3` 대신 `node -e` 로 `PRAGMA table_info(scores)` 확인.

### Task 0-2: DB 헬퍼 추가
**Files:** `lib/db/src/index.ts`
- `export interface ScoreRow { rank?: number; nickname; comment; combo; score; accuracy; videoId; updatedAt; me?: boolean }`
- `upsertScore({vid, nickname, comment, combo, score, accuracy, chartId, videoId})` → **기존 행보다 combo가 높을 때만 갱신**, `kstDay()`/`hashVid()` 재사용
- `getTopScores(limit = 10)` → `ORDER BY combo DESC, updated_at ASC LIMIT ?`
- `getScoreRank(vid)` → 내 행 + 내 순위(`SELECT COUNT(*)+1 FROM scores WHERE combo > ?`)
**검증:** node REPL 삽입/조회 스모크(테스트 DB `DB_PATH=Temp/bms-plan.db`).

### Task 0-3: API 3개
**Files:** `artifacts/api-server/src/routes/charts.ts` (또는 신규 `routes/scores.ts` + `app.ts` 마운트)
- `GET  /api/scores/top?limit=10` → `{ rows: [...] }` (닉네임/코멘트/콤보/점수/내것 여부는 vid 파라미터가 있으면 표시)
- `POST /api/scores` body `{vid, nickname, comment, combo, score, accuracy, chartId?, videoId?}`
  - 검증: 닉네임 1~12자, 코멘트 0~60자, `vid` 8~64자, combo 1~200,000 정수, 공백/개행 정리
  - **금칙어·링크 차단(2026-10-24 확정)**: `sanitize()` 유틸 — URL/도메인 패턴(`https?://`, `www.`, `t.me/`, `bit.ly`, `.com|.net|.kr` 등) **제거**, 한/영 금칙어 사전은 `*` 로 치환, 제어문자·연속공백 정리. **서버에서 최종 적용**(클라이언트는 글자수 카운터만)
  - 어뷰징 방어: `bumpOncePerDay("score", ip, "global", day)` → 하루 1회만 갱신 허용(초과 시 429)
  - 응답: `{ rank, row }`
- `GET  /api/scores/me?vid=` → `{ rank, row }` (없으면 404 아닌 `{rank:null,row:null}`)
**검증(수동, 테스트 서버 8099에서만):**
```bash
curl -s -X POST http://127.0.0.1:8099/api/scores -H 'Content-Type: application/json' \
  -d '{"vid":"smoketest0001","nickname":"테스트","comment":"첫 등록","combo":3800,"score":123456,"accuracy":99.1}'
curl -s "http://127.0.0.1:8099/api/scores/top?limit=10"
```
→ ⚠️ 테스트 행은 검증 후 **삭제**(실제 랭킹 오염) `DELETE FROM scores WHERE vid=hashVid('smoketest0001')`

---

## Phase 1 — 하단 고정 네비 (홈/플레이리스트/랭킹)

### Task 1-1: `BottomNav.tsx` 신규
**Files:** Create `src/components/BottomNav.tsx`
- 규격: `fixed bottom-0 left-0 right-0 z-40`, 배경 `#150a1e/92 + backdrop-blur + border-t border-white/8`, `paddingBottom: env(safe-area-inset-bottom)`(다른 화면과 동일 관례)
- 3탭(아이콘+라벨): `홈`(House) / `플레이리스트`(ListMusic·Star) / `랭킹`(Trophy) — 활성 = 핑크 `#FF5FA2` + 라벨 굵게, 비활성 = `text-white/45`
- `data-testid="bottom-nav"` / `nav-home` / `nav-playlist` / `nav-ranking`, 탭 높이 56px, `touchAction:"manipulation"`
- ⚠️ Tailwind v4 는 `-translate-x-1/2` 가 `translate:` **속성**이라 transform 애니메이션과 충돌 → 좌우 배치는 `left-0 right-0` + 내부 flex 로(기존 FeverOverlay 함정과 동일)

### Task 1-2: MenuPage 뷰 확장 + 네비 장착
**Files:** `src/pages/MenuPage.tsx`
- `viewMode` 타입에 `"playlist"` · `"combo-top"` 추가(line 321)
- 서브뷰 헤더의 타이틀/아이콘 매핑에 두 뷰 추가(line 761~ 의 삼항 지옥 → **`VIEW_META` 객체로 리팩터**해 3곳 이상 중복 제거)
- 루트 하단에 `<BottomNav view={viewMode} onChange={setViewMode} />` + 콘텐츠 컨테이너에 `pb-24`(네비 높이+safe-area) 추가
- 서브뷰의 뒤로가기 버튼은 **하단 네비와 공존**(뒤로 = 홈 탭과 동일 동작)

### Task 1-3: 레이아웃 회귀 검증
**검증(필수):**
```bash
# 1) 가로 스크롤 0 + 네비 고정 + safe-area
node <skills>/devops/bmstube-beta-ops/scripts/bms-layout-probe.mjs "http://127.0.0.1:8099"
node <skills>/devops/bmstube-beta-ops/scripts/bms-keymap-verify.mjs "http://127.0.0.1:8099" 9222   # 20/20 유지
```
- 실측 항목: `docScrollW === vw`(390·1440), 네비 rect.bottom == viewport bottom, 콘텐츠 마지막 카드가 네비에 가리지 않음(하단 여백 ≥ 72px)
- 플레이/리절트/에디터 화면에는 네비가 **없음**(MenuPage 미렌더 확인)

---

## Phase 2 — 추천 = 즐겨찾기 통합 (레코멘트)

### Task 2-1: favorites 구조화 + 12개 제한 해제 + 마이그레이션
**Files:** `src/store/configStore.ts`
```ts
export interface FavoriteItem {
  url: string; chartId: string | null; videoId: string | null;
  artist: string; title: string; thumb: string | null; addedAt: number;
}
// configStore: favorites: FavoriteItem[]
//   addFavorite(item) → 중복(url 또는 videoId) 제거 후 맨 앞, slice(0,12) 제거
//   removeFavorite(key) → url 또는 videoId 매칭 제거
// persist version 3 + migrate: string[] → FavoriteItem[](url만 있는 옛 데이터) 
//   ⚠️ persist 마이그레이션에서 ChartMetadata 를 채울 수 없으므로 videoId/artist/title 은 빈 값 허용 → 목록 렌더 시 서버 /charts 로 하이드레이트
```
**검증:** 옛 localStorage(`keybeat_config` v2, favorites:string[]) 상태로 로드 → 크래시 0 + 항목 유지.

### Task 2-2: 통합 토글 유틸
**Files:** Create `src/utils/favorites.ts`
- `isFavorite(chartIdOrUrl)`, `toggleFavorite(item)`, `toChartsShareUrl()`
- 서버 좋아요까지 함께: `likeAndFavorite(chartId, item)` = `POST /charts/:id/like` + `addFavorite` + `LIKED_KEY` 기록

### Task 2-3: ResultPage 좋아요 버튼 = 추천+즐겨찾기
**Files:** `src/pages/ResultPage.tsx` (`handleLike` 354 근처)
- 성공 시 `addFavorite({url: communityShareUrl, chartId: communityChartId, videoId, artist, title, thumb})`
- 문구: `좋아요` → **`추천`**(+ `❤️` 유지), 등록 후 `추천함 · 내 플레이리스트에 담김` 표시
- ⚠️ 기존 하루 1회 서버 가드는 유지(중복 등록 시 로컬만 토글)

### Task 2-4: 홈 카드/히어로에도 같은 토글
**Files:** `src/pages/MenuPage.tsx`(SongCard/Thumb 사용처)
- 카드 우상단 ☆/★ 버튼 → `likeAndFavorite` (커뮤니티 채보면 서버 좋아요도, 아니면 로컬만)
- 이미 즐겨찾기면 ★ 채워진 상태로 렌더

### Task 2-5: 검증
```bash
node <skills>/devops/bmstube-beta-ops/scripts/bms-fixes-verify.mjs "http://127.0.0.1:8099" 9222 kpi
```
- 리절트에서 추천 → 플레이리스트 탭에 그 곡이 나타남(새로고침 후에도 유지) · 해제 시 목록에서만 사라지고 서버 likes 는 감소하지 않음

---

## Phase 3 — 플레이리스트 탭

### Task 3-1: `PlaylistView.tsx`
**Files:** Create `src/components/PlaylistView.tsx` (+ MenuPage 에서 뷰 분기 렌더)
- 상단: 제목 `내 플레이리스트 (N곡)` + **정렬**(최근 담은 순 / 아티스트 / 곡명) + **검색 입력**
- 목록: 기존 `Thumb` 컴포넌트(4:5 세로 패널 + 블러) 재사용한 카드 그리드, 각 카드에 **빼기(✕)** 버튼 + 탭하면 플레이
- 빈 상태: "추천(❤️)을 누르면 여기에 담겨요" + 랜덤 추천으로 이동 버튼

### Task 3-2: 검색
- 로컬(내 목록) 검색 + **서버 전체 검색**(`/charts` 목록을 이미 받아오므로 클라이언트 필터): 곡명·아티스트 부분일치, 한글 자모 무시(`String.normalize("NFC")` + 소문자)
- 결과 카드에 ☆ 추가 버튼(→ 3-1 목록에 담김)

### Task 3-3: 아티스트 추천
**Files:** `src/components/PlaylistView.tsx`
- 내 즐겨찾기의 아티스트 집합 → `/charts` 에서 **같은 아티스트의 다른 곡** 우선 노출(없으면 인기순 폴백, 아티스트 반복 방지 로직 재사용)
- 섹션명 `내 아티스트에서 추천` · 각 카드에 담기 버튼

### Task 3-4: i18n + 빈 상태
**Files:** `src/i18n/dict.core.ts`(또는 `dict.mods.ts`) — 신규 키: `내 플레이리스트`, `검색`, `빼기`, `내 아티스트에서 추천`, `추천함 · 내 플레이리스트에 담김`, `플레이리스트가 비어 있어요`
- ⚠️ `t("...")` 추가 시 사전에도 반드시 넣기(없으면 한국어 폴백 → 영어 모드에서 한글 노출)

### Task 3-5: 검증
```bash
node <skills>/devops/bmstube-beta-ops/scripts/bms-verify.mjs "http://127.0.0.1:8099" 9222 home
node <skills>/devops/bmstube-beta-ops/scripts/bms-i18n-verify.mjs "http://127.0.0.1:8099" 9222   # 한글 잔존 0 유지
```

---

## Phase 4 — 콤보 랭킹 탭 + 등록 화면

### Task 4-1: 클라이언트 rank 유틸
**Files:** Create `src/utils/scores.ts`
- `getNickname()/setNickname()`, `getMyVid()`(=`bmstube_vid` 재사용, 없으면 생성)
- `fetchTop(limit=10)` / `submitScore(payload)` / `fetchMine()`
- `qualifiesForRanking(sessionBest, top10)` → 탑10이 10개 미만이면 `true`, 아니면 `sessionBest > 마지막(10위) combo`

### Task 4-2: `ComboRankView.tsx` (탑10)
- 행: 순위(1~3위 메달색) · 닉네임 · 코멘트 · **콤보**(강조) · 점수/정확도(작게)
- 내 기록이 있으면 **하이라이트 + 순위 고정 표시**(하단 스티키 "내 기록 7위 3,800")
- 새로고침 버튼 + "세션 최고 콤보 = 이어하기로 곡을 넘어가며 쌓인 최대 콤보" 안내문

### Task 4-3: 세션 최고 콤보 SSOT 정리
**Files:** `src/utils/autoNext.ts`, `src/pages/ResultPage.tsx`
- `SessionStats.bestCombo` 가 "세션 내 단일 최고 콤보"— 랭킹 제출값은 **`max(bestCombo, maxCombo)`** 로 계산(이어하기 이월 포함 실측 확인)
- ⚠️ `bmstube_session` 은 **sessionStorage** → 탭 닫으면 초기화. 랭킹 등록 시점 값은 반드시 제출 직전에 읽을 것(문서화)

### Task 4-4: `RankingRegister.tsx` (짜잔 애니메이션)
**Files:** Create `src/components/RankingRegister.tsx`
- 입력: 닉네임(기본값 localStorage, 12자) + 코멘트(60자) → `등록` 버튼
- 등록 후 연출: 리스트를 **등록 순위 위에서부터 아래로 스크롤**(sticky 컨테이너 + `scrollTo({behavior:"smooth"})`) → 내 행에 **"짜잔" 스케일/글로우 팝**(CSS 키프레임 `kp-rank-pop`, `prefers-reduced-motion` 시 생략 — 헤드리스 검증 시 `matchMedia` 오버라이드)
- 하단 버튼: `이어서 하기`(→ 리절트의 UP NEXT 로 진행) / **`건너뛰기` = 항상 노출(확정)** — 닉네임 미입력 상태로도 즉시 리절트로
- `data-testid="ranking-register"`, `nickname-input`, `comment-input`, `register-submit`

### Task 4-5: ResultPage 플로우 연결
**Files:** `src/pages/ResultPage.tsx`
- 결과 진입 시 `fetchTop()` → `qualifiesForRanking()` 이면 **`phase="register"`** 로 먼저 렌더(리절트 본문은 그 뒤)
- 등록 완료/건너뛰기 → `phase="result"`(기존 화면 그대로, 이어하기 포함)
- ⚠️ `session.plays`/`addSessionPlay` 는 **등록화면과 무관하게 1회만** 집계(현재 effect가 `[]` deps 인 것 유지)
- ⚠️ 자동 넘김 카운트다운은 **등록화면에서는 멈춤**(`ready=false` 취급)

### Task 4-6: 검증 (경계 케이스)
- ① 탑10 미달 → 등록화면 없이 기존과 동일 ② 10위 동점 → 자격 없음(`>` 기준) ③ 10위 초과 → 등록화면 → 등록 후 순위 표시 ④ 탑10이 3개뿐 → 무조건 자격
- 실측 하네스 확장: `bms-fixes-verify.mjs` 에 `rank` 모드 추가(합성 점수로 서버 응답 스텁 없이 테스트 DB 사용)

---

## Phase 5 — 쉐어 콤보 보전 (세션당 1회)

### Task 5-1: '이번 곡 시작 콤보' 기록
**Files:** `src/store/gameStore.ts` · `src/utils/autoNext.ts`
- 곡 시작 시점의 이월 콤보를 `streakStartCombo` 로 저장(`getSessionStats().carryCombo` 값을 곡 시작에 스냅샷; `resetGame` 순서 주의 — `setCarryCombo` 는 `resetGame` **뒤**에 호출되는 기존 관례 유지)
- ResultPage 에 `복원 대상 = streakStartCombo`(예: 900) 노출

### Task 5-2: 쉐어 버튼 말풍선 + 복원권 지급
**Files:** `src/pages/ResultPage.tsx` (share 버튼 712 근처)
- 지급 조건(2차 확정): **이번 곡에서 콤보가 끊긴 적이 있을 때**(=미스 1회 이상, 횟수 무관) **AND 세션에서 아직 지급/사용하지 않았을 때**
  - 콤보가 안 끊긴 판(무결주행) → 제안 없음 · 이미 세션에서 1회 쓴 뒤의 곡 → **쉐어 버튼은 유지, 보전 제안만 숨김**
- 말풍선(`role="status"`, `data-testid="share-restore-tip"`): `쉐어하면 '{900}부터 다시 시작할 수 있어요 (1회 한정)'`
- 쉐어 성공(=`navigator.share` resolve 또는 클립보드 복사 완료) → `sessionStorage["bmstube_restore_credit"] = {from: 900, grantedAt}` 저장 + `복원권 받았어요 · 다음 곡은 900부터!` 토스트
- 세션당 1회 = `sessionStorage["bmstube_restore_granted"] = "1"` **만** 사용(localStorage 일자 잠금 없음 — 사용자 확정)
  - F5 새로고침은 sessionStorage 가 유지되므로 **재지급되지 않음** ✓ · 탭을 닫고 새로 열면 새 세션 → 그날에도 다시 1회 가능(허용)
- ⚠️ `navigator.share` 는 취소해도 resolve/reject 가 브라우저마다 다름 → **복사 폴백도 지급으로 인정**(문서화)

### Task 5-3: 다음 플레이에 복원 적용
**Files:** `src/pages/ResultPage.tsx` (`goNext`) · `src/pages/MenuPage.tsx`(홈에서 시작할 때)
- 복원권이 있으면 다음 곡 시작 콤보 = `credit.from`(900) **그대로**(현재 콤보 이월보다 우선), 사용 후 플래그 삭제
- HUD `carry-notice` 문구 분기: `🔁 이어하기 +N` ↔ `🛟 쉐어 보전 — 900부터 다시 시작`

### Task 5-4: 검증
- 세션 900 시작 → 1011에서 콤보 끊김 → 리절트에 말풍선 표시 → 쉐어(클립보드 폴백) → 다음 곡 시작 콤보 = **900**(HUD 문구 확인) → 같은 세션에서 두 번째 지급 시도는 **불가**
- `node bms-fixes-verify.mjs 8099 9222 kpi` 회귀(기존 이어하기 콤보 이월 기능 그대로)

---

## Phase 6 — 마무리/배포

### Task 6-1: 품질 게이트
```bash
cd artifacts/rhythm-game && ./node_modules/.bin/tsc -p tsconfig.json --noEmit      # 0 에러
./node_modules/.bin/tsx "$LOCALAPPDATA/Temp/bms-<test>.ts"                          # 단위 테스트(임시 복사 후 실행)
node <skills>/devops/bmstube-beta-ops/scripts/bms-keymap-verify.mjs "http://127.0.0.1:8099" 9222   # 20/20
node <skills>/devops/bmstube-beta-ops/scripts/bms-i18n-verify.mjs "http://127.0.0.1:8099" 9222     # 19/19
node <skills>/devops/bmstube-beta-ops/scripts/bms-fixes-verify.mjs "http://127.0.0.1:8099" 9222 kpi
```

### Task 6-2: 배포 (백엔드 변경 포함 → **재시작 필요**)
```bash
cd artifacts/api-server && pnpm run build
node node_modules/vite/bin/vite.js build        # 프런트 (background 실행 — foreground 는 long-lived 오탐)
# 8080 리스너만 교체(터널 유지) → beta-ops 스킬의 "백엔드만 재시작" 절차
md5sum dist/public/index.html && curl -s https://sing.tail8e6e1a.ts.net/ | md5sum   # 일치해야 정상
```
- ⚠️ **11:45·18:45 finalize 시간대에 프런트 재배포 금지**(IG 컨테이너 사고 이력)
- ⚠️ 백엔드 재시작은 파괴적 동작 → **사용자 승인 필요**

### Task 6-3: 스킬/문서 갱신
- `bmstube-beta-ops` SKILL.md: 하단 네비·랭킹 API·scores 테이블·복원권 키·새 `viewMode` 2개 문서화
- `bmstube-shorts-publish`: 화면이 바뀌므로 카드/히어로 testid 변화가 쇼츠 캡처에 영향 없는지 확인

---

## 4. 리스크 / 열린 질문
| 리스크 | 대응 |
|---|---|
| **로그인 없음 → 랭킹 어뷰징**(콤보 조작) | 서버 상한 검증(combo ≤ 노트수×6+이월 상한 추정), 기기당 1행, IP+일 1회 갱신 제한. 완전 차단은 불가 → 베타 한계로 명시 |
| sessionStorage 세션 만료 | 세션 최고 콤보는 탭 종료 시 사라짐 → 등록 시점에만 제출(요구사항과 일치) |
| 하단 네비가 모바일 safe-area/가로스크롤 깨뜨림 | `env(safe-area-inset-bottom)` + `docScrollW === vw` 하네스 검증 필수 |
| favorites 마이그레이션(str→객체) | persist version 3 + 옛 데이터 관용 파싱, 하이드레이트 실패 시 제목 없이도 렌더 |
| 등록화면이 첫 곡에도 떠서 이탈 | **`건너뛰기` 항상 노출로 완화**(확정) — 탑10이 10개 미만이어도 원하면 바로 리절트로 |
| 쉐어 보전이 어뷰징 루프(무한 복원) | 세션당 1회 + 복원값 고정(늘리지 않음). **탭 재접속으로 세션 리셋 → 재획득은 사용자 확정으로 허용**(베타 한계로 문서화) |

**열린 질문 — 전부 해소 (2026-10-24)**
| 질문 | 확정 |
|---|---|
| 건너뛰기 버튼 | **항상 노출** |
| 인기 아티스트 | **플레이+추천 합계 상위**(서버 집계) |
| 플레이리스트 플레이 범위 | **즐겨찾기 + 담은 곡 모두 바로 플레이** |
| 복원권 잠금 | **세션당 1회(sessionStorage)** · F5 재지급 없음 · 탭 재접속 리셋 허용 |
| 랭킹 수정 UI | 없음(기기당 1행, 최고 콤보일 때만 갱신) |
| 금칙어·링크 | 적용(서버 `sanitize()`) |

→ **설계 확정 · 구현 착수 가능.**
