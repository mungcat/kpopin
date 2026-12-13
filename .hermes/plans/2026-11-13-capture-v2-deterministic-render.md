# 캡처 v2 — 실시간 스크린캐스트 → **결정적 오프라인 렌더**

작성 2026-11-13 · 요청: 종호님 *"녹화방식 오류 개선 … 캡처방식의 혁신이 필요해보이며 선도기술 웹서칭하고 바꿔서 기존 스톨오류 개선해보는거 어때?"*

---

## 0. 문제 정의 (실측 근거)

현재 캡처(`skills/devops/bmstube-beta-ops/scripts/bms-record.mjs`):
`CDP Page.startScreencast(jpeg q82)` → 프레임별 `metadata.timestamp` 로 duration 부여 → ffmpeg concat
→ `-vf fps=60 -fps_mode cfr` → yt-dlp 오디오를 `adelay` 로 합성.

**구조적 한계 3개 (이게 "프레임 딸림"과 "스톨 실패"의 뿌리다)**

| # | 원인 | 증상 |
|---|---|---|
| ① | **실시간 종속** — 게임 시계 = 유튜브 iframe `player.getCurrentTime()` (`GameEngine.tsx` `getCurrentTime`). 영상이 버퍼링/루프되면 시계가 멈춘다 | "영상이 멈췄어요" 스톨 → 녹화에 굳은 구간 → slope 이탈 → 실패 |
| ② | **프레임이 베스트에포트** — screencast 는 컴포지터 스크린샷. 부하/버퍼링 시 프레임 드랍·지터 | `fps=60` CFR 리샘플 → **프레임 딸림**(GUI·폰에선 멀쩡한데 영상만 끊김) |
| ③ | **동기화가 추정** — clock fit slope + `adelay` 로 사후 보정(정상 0.999 / 허용 0.985~1.015) | 편차 = 오디오 드리프트, 재시도 낭비 |

**오늘 실사고**: STAYC 'BEBE' — 채보 끝 48.08s ≥ 소스 48s → 3연속 스톨 → `state.bad`.
스킬에 기록된 결정적 패턴(`lastNoteEnd + 1.0 ≥ 소스 길이`)과 일치. **캡처 방식이 실시간이라 생기는 실패**다.

---

## 1. 정찰 결과 (건드릴 지점)

**앱** `C:/my_apps/BMStube/artifacts/rhythm-game/src`
- `components/GameEngine.tsx`
  · `gameLoop()` = `await getCurrentTime()` → `setCurrentTime()` → 스폰/판정/미스. **여기가 유일한 시계 입력**.
  · `videoEndedAtRef` — 영상이 끝나면 `gameClock.setWallOrigin(...)` 로 **벽시계로 이어서 흐르게 하는 모드가 이미 있다**(영상보다 긴 롱노트용).
  · `videoFallback` = "영상 없이 플레이" 모드도 이미 존재.
- `utils/gameClock.ts` — **시계 추상화가 이미 있음**(`anchor() / setWallOrigin() / now() / needsPoll() / reset()`).
  → **네 번째 소스(고정 스텝 가상 시계)를 추가하는 것이 자연스럽다.**
- 캔버스: `NoteCanvas.tsx`(노트 레인) · `HitVfxCanvas.tsx`(판정 이펙트). MV = `youtube-player` iframe(교차출처 → 페이지가 픽셀을 못 읽음). HUD/판정 텍스트 = DOM.

**하네스** `bms-record.mjs` — screencast 수집 + clock fit + ffmpeg 합성. 교체 대상.

---

## 2. 옵션

### 🥇 A. 결정적 오프라인 렌더 (추천 · "캡처의 혁신")
`?capture=1&fps=60` 모드에서 **시계를 프레임 인덱스로 고정 스텝** 구동:
`t = i / 60` → 렌더 완료 대기(rAF) → 픽셀 회수(WebCodecs `VideoEncoder` 또는 PNG) → 다음 프레임.
MV 는 **로컬 mp4**(`/pub/mv/<id>.mp4`)로 재생.
- ✅ **프레임 드랍이 구조적으로 불가능**(우리가 프레임을 완성시키고 넘어간다) → 정확히 60fps CFR
- ✅ **오디오 동기가 구성상 정확** (t=0 이 정의값 → slope/adelay/재시도 불필요)
- ✅ **스톨 원천 제거** (실시간 재생에 의존하지 않음) → 채보가 소스보다 길어도 무한 루프/정지 없음
- ✅ 실시간보다 빠름(60초 곡 = 20~60초 렌더), 재현 가능(같은 입력 = 같은 출력)
- ⚠️ 앱 수정 필요(시계 모드 + 캡처 훅 + 로컬 MV), 하네스 신규 스크립트
- 참고: WebCodecs `VideoEncoder` 는 `new VideoFrame(canvas, {timestamp})` 로 **프레임별 정확한 타임스탬프**를 주고 하드웨어 가속 H.264 를 쓴다(MediaRecorder+ffmpeg.wasm 대비 10~30× 빠르고 손실 1회). "실시간이 아니어도 되면 모든 프레임을 천천히 처리하라"가 공식 권고 — 우리 케이스가 정확히 그 경우다.

### 🥈 B. 로컬 MV 교체만 (중간 단계 · 저비용)
iframe → 로컬 `<video src="/pub/mv/<id>.mp4">`. 서버는 기존 `/pub` 정적 라우트 재사용.
- ✅ 버퍼링 스톨의 **대부분** 소멸, 캡처 픽셀 접근 가능(다음 단계 토대)
- ⚠️ 프레임 드랍(②)과 동기 추정(③)은 남음 → "프레임 딸림"은 계속
- 비용: 앱 소수 수정 + 하네스 소수 수정 (반나절 이내)

### 🥉 C. CDP 가상시간 캡처
`Emulation.setVirtualTimePolicy` 로 가상시간을 진행시키며 screencast. 앱 수정 최소.
- ⚠️ 유튜브 iframe 재생은 가상시간 통제 밖 → 시계가 안 흐를 위험. 실효 불확실(파일럿 필요).

### D. 현행 유지 + 스톨 곡 사전 제외
앱/하네스 그대로, 길이 게이트로 스톨 곡을 큐에서 제외. **품질 개선 0** (프레임 딸림 그대로).

---

## 3. 단계별 구현

**Phase 1 (=A의 선행 = B)** — 로컬 MV 소스
1. 서버: MV mp4 를 `/pub/mv/<videoId>.mp4` 로 서빙(기존 `/pub` 라우트 재사용, `data/pub/mv/`).
2. 앱: `?mv=` 또는 capture 플래그가 있으면 iframe 대신 로컬 `<video>` 로 재생(시크/재생 API 동일 인터페이스로 감싼다).
3. 검증: 스톨 실패곡 1곡(예: STAYC 'BEBE')으로 스톨 0 확인 + 프레임 수 비교.

**Phase 2 (=A)** — 결정적 스텝 렌더
1. `gameClock` 에 `virtual` 모드(`setVirtual(t)`) 추가. 캡처 모드에서 `gameLoop` 이 `t = i/fps` 로 구동.
2. `window.__captureStep(i)` 노출 — 시계 설정 → rAF 대기 → 렌더 완료 → (a) `VideoEncoder.encode(new VideoFrame(canvas,{timestamp:i/fps*1e6}))` 또는 (b) `canvas.toBlob`.
3. `bms-record-capture.mjs` 신설 — 0..N 루프 → 프레임/인코더 → 오디오(m4a) t=0 합성.
4. 게이트 교체: `dropped == 0` · `frames == round(fps*len)` assert · **slope 검사 폐지**.
5. 기존 `bms-record.mjs` 는 **폴백으로 보존**(공존, capture 플래그 없으면 기존 경로).

**Phase 3** — 부활 발행: `state.bad` 의 스톨 실패곡을 신규 캡처로 순차 재제작·발행.

---

## 4. 검증 (A/B)

- 같은 곡 하나를 **현행 vs 신규** 로 나란히 캡처 →
  · 프레임 수 / dropped / 정확 길이 (`ffprobe -count_frames`)
  · 오디오 오프셋: 시작 0.6초 볼륨(정상 ≈ −10dB, 무음 ≈ −91dB) + `astats` 비교
  · `atResult=true`, 결과 화면 도달, slope 대신 **프레임 수 == 길이×60** assert
- 스톨 실패 이력 곡 3곡으로 스톨 0 확인 → 그때 부활 발행 승인.
- 롤백: capture 플래그 OFF = 기존 동작 100% 동일.

## 5. 리스크 · 결정 필요

1. **MV 로컬 파일화의 부작용** — 유튜브 **임베드 차단 곡(BTS 등)도 재생 가능**해진다(=제품 동작 변경).
   원하면 `capture=1` 에서만 로컬 MV 를 쓰고 일반 플레이는 현행 유지.
2. WebCodecs 브라우저/드라이버 편차 → PNG/JPEG 폴백 필수(품질만 낮아지고 정확성은 유지).
3. 트림·하이라이트·카드 굽기 로직은 그대로 재사용(이미 클립 시간 기준).
4. 초기 개발 중에는 기존 슬롯을 건드리지 않는다(별도 out 디렉터리에서 검증).
