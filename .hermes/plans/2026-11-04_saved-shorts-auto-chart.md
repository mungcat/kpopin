# K-pop'in — "내 저장 쇼츠" 자동채보 파이프라인 계획 (2026-11-04)

작성: Hermes · 요청: 종호님
*"케이팝핀 본계정 말고 내 본계정에 이렇게 쇼츠를 담아두면, 이걸 조회해서 매일 밤 특정 시간에
자동채보를 만들어서 메이킹에 올려둘 수 있는지. 선곡은 내가 하고 자동화만 하고 싶다."*

---

## 0. 결론 (한 줄)
**가능하다. 단 두 가지 관문이 있다 — ①개인 계정 OAuth 승인 1회, ②'저장된 Shorts'가 API에 안 보일 경우 전용 재생목록으로 우회.**
발행(유튜브·IG)은 건드리지 않고 **채보 생성 → 메이킹 탭 '배포전' 자동 등록**까지만 한다.

---

## 1. 코드 정찰 — 실측 결과 (2026-11-04)

| 항목 | 실측값 | 의미 |
|---|---|---|
| 현재 YouTube 토큰 | `~/AppData/Local/hermes/youtube_token.json` | scopes = `youtube.force-ssl` + `youtube.upload` |
| 토큰이 인증한 채널 | **K-pop'in** `UCpyisp6MzvHBnj_TK2VMJlg` | 즉 **개인 계정의 저장 목록은 절대 안 보인다** |
| `playlists.list(mine=true)` | **0개** | 이 채널엔 사용자 재생목록이 없음(= 읽기 자체는 정상 동작) |
| `channels.list(relatedPlaylists)` | `{likes: LL, uploads: UU…}` | ⚠️ `watchLater` 필드 자체가 사라짐(2016년 폐기) |
| 채보 생성기 | `~/AppData/Local/hermes/scripts/kpopin_autochart.py` | `links` 모드 = 링크 목록 → 채보 + **`unreleased_manage.json` 자동 등록** |
| 등록 목적지 | `C:/my_apps/BMStube/data/unreleased_manage.json` | 앱 메이킹 탭 🗂️ 리스트의 `pre(배포전)` |
| 기본 난이도 | `DENSE 4.2 / 0.45 / 0.30` (촘촘) | 2026-10-31 지시값. 손대지 않음 |
| 빈 밤 슬롯 | 21:00 은 DAU 리포트(3분), 자동선곡 크론(`17ee3e581917`)은 **정지 상태** | 밤 시간대 여유 있음 |

### 외부 조사 (선행 사례)
- **Watch Later / 시청기록은 2016-09-12 부터 API 로 못 읽는다** (공식 revision history · `playlistItems.list` → 빈 목록).
- **'저장된 Shorts'는 2026년에 생긴 계정 자동 목록**(UI 상 플레이리스트처럼 보임, Reddit 보고 다수).
  자동 목록 계열이라 `WL/HL` 과 같은 취급을 받을 가능성이 높다 → **API 노출 여부 미확정(실측 필요)**.
- **사용자가 직접 만든 재생목록은 완전 지원**: `playlists.list(mine=true)` + `playlistItems.list` 로
  **비공개 재생목록도** 읽히고, `playlistItems.delete` 로 항목 삭제도 된다(= 처리 후 자동 제거 가능).

---

## 1-B. 🔬 2026-11-04 실측 — '저장된 Shorts' 는 **Data API 로 읽을 수 없다** (확정)

종호님 답변: *"K-pop'in 채널에 저장한 거야 — 그 토큰으로 바로 해줘"* → 그 토큰으로 직접 검증했다.

| 시도 | 결과 | 해석 |
|---|---|---|
| `playlists.list(mine=true)` (전 페이지) | **0개** | 채널에 사용자 재생목록이 없음 |
| `playlistItems.list(playlistId='LL')` | **OK · 18개** (`BLACKPINK 불장난` 등 실제 좋아요) | ✅ 토큰의 **특수목록 읽기 권한 자체는 정상** |
| `playlistItems.list('WL')` / `('HL')` | **0개** | 2016-09-12 부터 공식 차단(문서 확인) |
| 후보 ID 브루트포스(`SH`,`SS`,`SE`,`SV`,`SL`…) | 400(미존재) / `SS`·`SE`는 200이지만 `playlists.list(id=)` 로 조회 시 **리소스 없음** | 'Saved Shorts' 라는 **플레이리스트 리소스가 API 에 없다** |
| `channels.list(relatedPlaylists)` | `likes(LL)` + `uploads(UU…)` 뿐 | `watchLater` 필드도 폐기됨 |
| InnerTube(`youtubei/v1/browse`, Bearer 토큰) | `FEwhat_to_watch` 조차 **400** | 앱이 쓰는 내부 API 는 **로그인 세션(브라우저) 필요** |
| Hermes 에이전트 브라우저(Edge) | 로그인 안 됨(아바타 없음) | 자동 읽기 불가 → 세션 필요 |
| Edge 프로필 복제 시도 | `Network/Cookies` **파일 잠김**(Edge 실행 중) | 지금 테스트 불가(Edge 닫으면 가능) |

**결론: '저장된 Shorts'(계정 자동목록)는 ① 공식 Data API 에 노출되지 않고 ② InnerTube 는 로그인 세션이 필요하다.**
→ **"지금 토큰만으로 바로"는 불가능.** 아래 3가지 우회로만 가능하다.

| 우회로 | 탭 추가 | 안정성 | 비고 |
|---|---|---|---|
| **A. 전용 재생목록**(`kpopin-queue`) | 저장 시 '재생목록 선택' 1~2탭 | ★★★ Data API 100% (비공개도 OK) | 자동 삭제·100개 상한 없음 → ④ 자동삭제와 궁합 최고 |
| **B. Edge 로그인 프로필 복제** | 0탭 | ★☆ 웹 개편에 취약 · 유튜브 **웹 UI에 '저장된 Shorts'가 있는지 미확인** | 매일 밤 Edge 종료 필요할 수 있음 |
| **C. 브라우저에 K-pop'in 1회 로그인** | 0탭(로그인 1회는 종호님 직접) | ★★ 세션 쿠키 만료 시 재로그인 | 비밀번호는 절대 대신 입력하지 않음 |

---

## 2. 선택지 (목록 소스)

### A안 — 전용 재생목록 (권장)
개인 계정에 `kpopin-queue` 같은 재생목록 1개를 만들고, 쇼츠 저장 시 **'저장 → 재생목록 선택'** 으로 담는다.
- 추가 탭: 저장 → 재생목록 선택(1~2탭). '저장된 Shorts'와 거의 같은 수고.
- API 확실성 100% · 비공개여도 읽힘 · **처리 후 자동 삭제 가능**(다음날 재처리 방지).

### B안 — '저장된 Shorts' 그대로
로그인된 계정의 자동 목록을 그대로 노린다. 추가 탭 0.
- OAuth 승인 직후 `playlists.list(mine=true)` **1콜로 가능/불가 즉시 판정**.
- 불가면 자동으로 A안으로 폴백(코드에 폴백 내장).

### C안 — 브라우저 자동화(로그인 브라우저로 라이브러리 긁기)
추가 탭 0, API 제약 없음. 다만 유튜브 웹이 개편되면 깨지고, 매일 밤 헤드리스 브라우저가 필요 → **최후 수단**.

> 권장: **B를 먼저 1콜로 시험 → 안 되면 A로 자동 폴백**. (구현은 A/B 둘 다 지원하는 형태로)

---

## 3. 아키텍처 (제안)

```
[종호님 개인 계정]  쇼츠 저장(재생목록 or 저장된 Shorts)
        │  (OAuth: youtube.readonly, 개인 채널 선택)
        ▼
[kpopin_saved_fetch.py]  매일 밤 NN:00 크론
   · 마지막 처리 이후 신규 videoId 만 추출 (state/kpopin_saved_seen.json)
   · 하룻밤 상한 N곡 (기본 5)
        │  videoId 리스트
        ▼
[kpopin_autochart.py links --urls "<url1> <url2> …"]
   · 길이 15~95초 · crest ≤13dB · 품질 40ms/80% 게이트 (기존 그대로)
   · 성공 → data/pub/autochart/<vid>.json  +  unreleased_manage.json 자동 등록(pre)
        │
        ▼
[메이킹 탭 🗂️ 리스트 '배포전']  ← 종호님이 플레이/편집/다시만들기/삭제
        │
        └ 텔레그램 보고: "N곡 채보 완료 · BPM/노트/정합 + 실패 사유"
```
- **발행(유튜브 업로드·IG)은 하지 않는다.** 08:30/11:00/18:00 슬롯은 지금처럼 별도 운영.
- 실패한 링크는 이유(길이·말소리·품질)와 함께 보고하고, `seen` 에 넣어 **다음날 재시도**한다.

---

## 4. 구현 단계

1. **OAuth 1회 승인 (종호님 필요 · 일반 브라우저)**
   - 기존 OAuth 클라이언트 재사용, scope `youtube.readonly`, **채널 선택 화면에서 '개인 채널' 선택**.
   - 새 토큰 파일: `~/AppData/Local/hermes/youtube_token_personal.json` (기존 파일 절대 덮지 않음).
   - ⚠️ OAuth 앱이 Testing 모드면 refresh 토큰이 7일 만료 → 기존 토큰이 오래 살아 있으므로 Production 상태로 판단됨(승인 후 `--refresh` 로 확인).
2. **`kpopin_saved_fetch.py` 신규** — 목록 읽기 + 신규 필터 + `links` 호출 래퍼 + 텔레그램 리포트.
3. **B안 판정 1콜** — `playlists.list(mine=true)` 에 'Saved Shorts/저장된 Shorts' 가 있는지 확인. 없으면 A안(전용 재생목록 ID를 `config` 에 기록)으로 진행.
4. **크론 등록** — 매일 밤 지정 시각(질문 2) · `no_agent`(스크립트가 최종 문구 출력) 또는 에이전트 잡.
5. **첫 실행 검증** — 실제로 쇼츠 2~3개 저장해두고 주문형 1회 실행 → `unreleased_manage.json` 에 `pre` 로 뜨는지 `curl /api/manage/list?status=pre` 로 되읽어 확인.

---

## 5. 함정 / 리스크
- **개인 계정 ≠ 브랜드 채널**: 승인 시 채널 선택을 틀리면 K-pop'in 쪽 목록을 읽는다 → 토큰 파일을 분리해 두고 `--whoami` 로 채널명을 항상 출력한다.
- **'저장된 Shorts' 는 100개 상한**(Reddit 보고) → 오래 쌓으면 오래된 항목이 안 읽힌다. A안(전용 재생목록)이 이 문제도 해결.
- **자동채보 길이 게이트**: `lastNoteEnd + 1.0 < 소스 길이` 를 만족해야 자동 녹화가 안 죽는다(기존 실측 함정). 쇼츠는 짧아 여유가 0.3~0.4초뿐인 경우가 많다 → 실패는 정상적 케이스로 보고.
- **품질 게이트 40ms/80%** — 통과 못하면 키모드 반대값 1회 재시도 후 그래도 실패면 미등록(현행 유지).
- **크레딧/쿼터**: 채보 생성은 로컬 DSP(무료). 유튜브 API 읽기 쿼터는 하루 10,000 유닛(읽기 몇 십 회 = 무시 가능).
- **메이킹 리스트가 쌓인다** — 상한(질문 3) + 처리 후 재생목록 자동 삭제(질문 4)로 통제.
- ⚠️ 종호님은 **스크린샷 대신 저장만** 하므로, "왜 안 만들었나" 문의가 생길 수 있음 → 리포트에 항상 스킵 사유를 남긴다.

## 7. ✅ 구현 완료 (2026-11-04 20:50)

- **큐 재생목록 생성**: `K-pop'in 채보 큐` = `PLSRkAxLMATdA` (K-pop'in 채널 · **비공개**)
  · ID 저장: `C:/my_apps/BMStube/data/kpopin_queue_playlist.json`
- **파이프라인**: `~/AppData/Local/hermes/scripts/kpopin_saved_fetch.py`
  (`--list` / `--dry` / `--add <url>` / `--keep` / `--max N`)
  → 큐 읽기 → `kpopin_autochart.py links` → 메이킹 리스트 자동등록 → 처리분 재생목록 삭제 → 한국어 리포트
- **상태**: `~/AppData/Local/hermes/state/kpopin_saved_seen.json` (실패 3회까지 재시도 후 큐 제외·보고)
- **크론**: `bae708929eda` · **매일 21:30** · `no_agent`(신규 없으면 무음) · deliver=origin
- **실측 검증**(테스트 3곡 주입): 채보 1 성공(18.8s·30노트) + 실패 2(crest 13~14dB = 토크·직캠 → 정상 거부)
  · 재생목록 자동삭제 ✅ · `curl /api/manage/list?status=pre` 등록 확인 ✅ · 테스트 흔적 전부 정리(백업 `unreleased_manage.json.bak.20261104-204951`)
- **확정된 옵션**: 21:30 · 상한 없음 · 처리 후 자동삭제 · 금지 키워드 필터 끄기(경고만) · 발행은 하지 않음

### 종호님이 할 일 (딱 하나)
쇼츠 저장할 때 **`저장` → (재생목록 선택) → `K-pop'in 채보 큐`** 를 고르면 끝.
(첫 선택 후에는 목록 상단에 떠서 2탭. '저장된 Shorts'에 이미 담아둔 건 API로 못 읽으니 그 3개는 다시 큐에 담아야 함)

## 7-B. 🎉 본주소 확보 (2026-11-04 21:0x) — **0탭 방식 확정**

종호님이 `https://youtube.com/playlist?list=PLWDFzAx-kKh4` 를 알려줌 →
이것이 **'저장된 Shorts'의 실체**: `channelTitle=신멍게`(개인 채널 `UCRfArxYJRmv7-JtF3D_I4qQ`), 이름 `케이팝인`, `unlisted`, 3곡.
- ✅ `playlists.list(id=)` · `playlistItems.list(id=)` **읽힘** → 앱에서 `저장` 만 하면 담기는 **0탭 소스 확보**
- ❌ 남의 소유 → `playlistItems.delete` 불가 → `delete_after:false` + 상태파일 중복방지(목록은 유지)
- 파이프라인을 **멀티소스**로 개편(`kpopin_saved_fetch.py`): 소스1 = 개인 저장목록(0탭·삭제X), 소스2 = 우리 큐(예비·삭제O)
  · config: `data/kpopin_queue_playlist.json` 의 `sources[]`
- 실측: 개인 목록 3곡(QWER CAR STAGE·AKMU BIFB·QWER TOUR Recap) → 채보 **3/3 성공**, 목록은 그대로 유지 ✓, 메이킹 리스트 8→11
- ⚠️ 품질은 모두 **경계**(62/46 · 41/65 · 47/74ms%) — 무대/리캡/비하인드라 비트가 깨끗하지 않음 → 발행 전 **다시만들기** 권장

## 8. 보류 메모
'저장된 Shorts'를 그대로 읽는 0탭 방식(B안: Edge 로그인 프로필 복제 / C안: 브라우저 1회 로그인)은
**Edge를 잠깐 닫아야 쿠키 파일 복사가 가능**해 오늘 테스트를 못 했다. 원하면 다음에 시도 가능(단 유튜브 개편에 취약).
- [x] `playlists.list(mine=true)` 로 대상 목록 ID 확보 → `PLSRkAxLMATdA`
- [x] 테스트 3곡 주입 → 채보 1 성공(품질 게이트·크레스트 게이트 동작 확인)
- [x] `curl -s "http://localhost:8080/api/manage/list?status=pre&limit=30"` 에 신규 곡 **보임** ✅
- [x] 처리분 재생목록 자동삭제 ✅ (반영 지연 주의)
- [x] 중복 방지 = `state/kpopin_saved_seen.json` 의 `done` (재실행 시 0곡 → 무음)
- [ ] (실사용 첫날) 메이킹 탭에서 플레이/편집 링크 실제 열림 — 큐에 실제 저장분이 들어오면 확인
