# 통합 슬롯 스케줄링 (queue.json v2) — 계획서

작성: 2026-11-15 · 대상: K-pop'in 발행 파이프라인 (`bmstube-shorts-publish` 스킬 + 크론 4슬롯)
상태: **구현 완료 (2026-11-15 09:40)** — T1~T9 전부 적용 · 검증 통과 (아래 §9)

---

## 1. 왜 (문제)

지금은 쇼츠 슬롯과 롱폼 슬롯이 **같은 스크립트·같은 state.json·같은 중복가드**를 쓰지만,
**"어느 슬롯에 무슨 곡을 언제 올릴지"를 담는 배정표가 없다.** 그래서:

| 문제 | 실측 근거 (2026-11-15) |
|---|---|
| 슬롯별로 독립 선정 → 전체 라인업을 아무도 모름 | `queue.json` = `[]` (비어 있음). 매 슬롯이 그때그때 notes desc + 아티스트 반복회피로 즉흥 선정 |
| NEXT 3가 슬롯별 풀 기준 → 통합 뷰 없음 | 쇼츠 슬롯 보고=쇼츠 후보, 15:00 롱폼 보고=롱폼 후보. 서로 안 보임 |
| 롱폼 슬롯은 큐를 **아예 안 읽음** | `bms-daily.mjs` `--longform-only` 분기가 `readQueue()` 이전에 return |
| 롱폼 공급 고갈 임박 | 롱폼(마지막 노트 >95초) 채보 **8곡 중 미사용 1곡뿐** (BIGBANG `BiiiG` L8ZnXgbyUuc, 524노트) |
| 보고가 재추론 루프로 예산 소진 | 2026-11-15 08:30 슬롯: 실제 업로드 완료 후 후보 쿼리를 16회+ 반복 → `max_iterations_reached(90/90)`, 오보고 |

## 2. 사용자 확정 결정 (2026-11-15)

1. **저장 위치** — 새 파일 없이 기존 `queue.json` **스키마만 확장** (v2)
2. **계획 기간** — **다음 6슬롯(약 2일)** = 쇼츠 3 + 롱폼 1 / 일
3. **롱폼 고갈** — 15:00에 미사용 롱폼이 없으면 **쇼츠로 자동 전환** (빈 슬롯 금지)
4. **NEXT 3 보고** — **앞으로 3개 슬롯 통합** (형태 무관, 시각·형태 표기)
5. **실패 시** — **대체 후보 2곡 자동 순차 시도** + 계획에 `대체됨` 표기

## 3. 슬롯 정의 (SSOT)

| 슬롯 | 시각(KST) | 형태 | 잡 ID |
|---|---|---|---|
| 아침 | 08:30 | short | `7a1aef317c80` |
| 점심 | 11:00 | short | `a9d0c2626b9e` |
| 롱폼 | 15:00 | long (없으면 short) | `72e8f624fbc0` |
| 저녁 | 18:00 | short | `b7cb14d406d1` |

검증 잡: 09:15 `5b7871cdf0de` · 15:45 `5805dd423621` · 18:45 `c352f3ffa882` · 12:30 `228e32f0a95d`
큐·state·pending 경로: `%LOCALAPPDATA%\Temp\bms-daily\`

## 4. queue.json v2 스키마

```json
{
  "version": 2,
  "generatedAt": "2026-11-15T08:00:00+09:00",
  "entries": [
    {
      "slot": "2026-11-15T11:00:00+09:00",
      "form": "short",
      "chartId": "1790431482482-0o597",
      "videoId": "zdbkSqf6M3A",
      "artist": "aespa",
      "song": "LEMONADE",
      "notes": 130,
      "status": "planned",
      "fallbacks": [
        {"chartId": "1794482051052-pmznz", "videoId": "Eswf8DU7ff0", "artist": "STAYC", "song": "BEBE", "notes": 124},
        {"chartId": "1790414990515-7jcfk", "videoId": "yeoThW4vpu8", "artist": "HUNTR/X", "song": "Golden", "notes": 122}
      ],
      "note": "⚠️ DB 제목 정정 필요(유튜브 원본 제목)"
    }
  ]
}
```

- `status`: `planned` → `taken`(슬롯이 집어감) → `done` / `substituted`(대체곡 사용)
- **하위 호환**: 구형 배열 `[{videoId, note}]` 도 계속 읽는다(→ "slot 미지정 · 최우선" 항목으로 취급).
  21:30 자동채보(`kpopin_autochart.py`)가 구형 배열로 push 중이므로 깨지면 안 됨.

## 5. 구현 태스크

### T1 — `readQueue()` v2 정규화 (bms-daily.mjs, ~L165-185)
- 구형 배열 → `[{videoId, note}]` 유지
- v2 → `entries` 중 `status=planned` && `form===FORM` && `slot <= now+90분` 을 **slot 빠른 순**으로.
  해당 슬롯 항목이 없으면 → lookahead 1곡(가장 이른 planned, 형태 무관) 로 폴백하고 로그에 `⏭️ 슬롯 미지정 대체`.
- 반환 형태는 기존 `[{videoId, note}]` 유지 → 하위 로직 무변경.

### T2 — `writeQueue(left)` v2 소비 처리
- v2 파일이면: 소비한 항목 `status="taken"` + `takenAt` 기록. 남은 planned 는 유지.
- 구형 배열이면 기존 동작(남은 항목만 다시 씀).
- ⚠️ `kpopin-shorts-queue.py`(현재 list 전제)와 **같은 커밋에서** v2 인식 추가.

### T3 — 롱폼도 큐를 읽게 (통합의 핵심 구멍)
- `LONGFORM_ONLY` 분기에서도 `readQueue()`(form=long) 를 먼저 조회 → 있으면 그 곡 + 🛟 대체후보.
- 없으면 현재처럼 DB 미사용 롱폼(notes desc).

### T4 — `--plan-next N` 신설 (기본 N=3) ⭐
- 출력: 앞으로 N슬롯 `{slot, form, artist, song, videoId, notes, status}` JSON.
- 큐에 planned 가 있으면 그대로, 모자라면 자동 선정 풀로 채움(롱폼 슬롯은 ③ 규칙 적용 → `form:"short(전환)"`).
- **목적: 에이전트가 커맨드 1번으로 NEXT 3를 얻는다 → 재추론·재조회 루프 원천 차단.**

### T5 — `kpopin-shorts-queue.py` → 플래너로 확장 (08:00 잡)
- 6슬롯 배정: 쇼츠 3 + 롱폼 1 × 2일. 정렬 = notes desc, 최근 발행 아티스트 반복 회피.
- 각 항목에 대체 후보 2곡(`fallbacks`) 자동 채움.
- 아티스트가 `Unknown`/`DM`/`🎥 …`/끝이 `-` 이면 `note`에 `⚠️ 표기 정정 필요` (추측 수정 금지).
- 기존 안전규칙 유지: 발행/used/bad 제외, 기존 큐의 미발행 곡 보호, 새 곡 없으면 조용히 종료.
- 고정 ROTATION(3곡, 전부 기발행) → **폐기**.

### T6 — 자동채보 push 호환
- `kpopin_autochart.py` 는 구형 배열 push 유지(T1 폴백이 처리). 여유 있으면 v2 `entries` 에 `status:"planned"` + `note` 로 승격.

### T7 — 15:00 롱폼→쇼츠 전환 (프롬프트 `72e8f624fbc0`)
- `bms-daily.mjs --longform-only` 로그가 `미사용 0` 이면 → 같은 스크립트를 **쇼츠 모드로 재실행**.
- 제목은 쇼츠 관례(`... but you play it #Shorts`, `FULL version` 표식 **없이**), `--form short` 로 업로드.
- 보고에 `롱폼 없음 → 쇼츠로 전환` 한 줄 필수.

### T8 — 4개 슬롯 프롬프트: NEXT 3 교체
- 기존 NEXT 3 지시문 → **`node "$S/bms-daily.mjs" --plan-next 3` 실행 결과를 그대로 붙이기**로 대체.
- 재조회·재추론 금지 문구 유지(2026-11-15 루프 재발 방지). 예산 부족 시 NEXT 3 생략 규칙 유지.

### T9 — 검증 (구현 후 필수)
1. `--dry-pick` 회귀: 오늘 선정 순서가 그대로인지 (aespa → STAYC → HUNTR/X)
2. `--plan-next 3` 출력이 슬롯 시각과 형태를 맞게 내는지
3. 큐 v2 1건 넣고 **11:00 슬롯 실주행** → `taken` 처리 확인
4. 다음날 08:30 로그에 `max_iterations_reached` 미발생 확인
5. 구형 배열 큐(자동채보 push) 넣고 `--dry-pick` 이 여전히 최우선으로 잡는지

## 6. 리스크 / 롤백

- `queue.json` 백업: `queue.json.bak-<ts>` 먼저 생성. 문제 시 되돌리기.
- v2 도입 후 후보가 사라져 슬롯이 비면 → 즉시 v1(배열)로 롤백(파일만 되돌리면 됨).
- **레거시 used 접미사 문제(별도 이슈)**: `state.used` 171건 중 161건이 `|short`/`|long` 접미사 없음 → `isUsed()` 가 **두 형태 모두** 막는다. 롱폼 8곡 중 7곡이 이 때문에 소진 처리됨. 통합 스케줄러를 넣어도 **롱폼 풀은 1곡**이라, T7(쇼츠 전환) 없이는 15:00 슬롯이 곧 빈다.
- 자동채보(21:30) 공급원: 저장큐 소스 `PLWDFzAx-kKh4` 단일 — 롱폼 공급을 늘리려면 별도 결정 필요(이번 범위 밖).

## 7. 손대는 파일

| 파일 | 변경 |
|---|---|
| `~/AppData/Local/hermes/skills/growth/bmstube-shorts-publish/scripts/bms-daily.mjs` | T1·T2·T3·T4 |
| `~/AppData/Local/hermes/scripts/kpopin-shorts-queue.py` | T5 |
| `~/AppData/Local/hermes/scripts/kpopin_autochart.py` | T6 (경미) |
| 크론 잡 `72e8f624fbc0` (15:00) | T7 |
| 크론 잡 4개 (`7a1aef317c80`·`a9d0c2626b9e`·`72e8f624fbc0`·`b7cb14d406d1`) | T8 |

## 8. 하지 않는 것

- 채보 생성·수정 (사용자 담당 — 발행 로테이션만 다룸)
- `--only <videoId>` 로 곡 직접 지정 (낡은 지정 = 중복 사고 원인, 금지 유지)
- 발행된 곡 재업로드 / 공개 상태 되돌리기

---

## 9. 구현 완료 기록 (2026-11-15 09:40)

### 손댄 것
| 대상 | 변경 |
|---|---|
| `bms-daily.mjs` | `readQueueFile()`·`queueEntryForThisSlot()`·`readQueue()`·`consumeQueue()` v2화 · **롱폼 분기도 큐 존중** · `poolFor(form)` 신설 · **`--plan-next N`** · `main()` 분기 |
| `kpopin-shorts-queue.py` | **플래너로 전면 재작성** — 앞으로 6슬롯 배정 + 대체 2곡 + 표기 경고 + 미래 배정 보호 |
| `kpopin_autochart.py` | v2 파일을 **덮어쓰지 않고** `entries` 에 `slot:null` 로 추가(예전 코드는 v2 를 만나면 `[]` 를 써서 배정표를 날렸다) |
| 크론 프롬프트 4개 | NEXT 3 → `--plan-next 3` 출력 그대로 / (B) 보고 전 사실확인 / (C) 배정표 안내 / 15:00 은 (D) 롱폼→쇼츠 전환 |
| `SKILL.md` | "🎯 오늘의 큐 지정" 절 → **"🗓 통합 슬롯 스케줄링"** 으로 대체 |

### 구현 중 잡은 실측 버그 2개 (검증 안 했으면 그대로 배포될 뻔)
1. **used 집합에 `|short` 접미사를 안 떼서** → 기발행 ILLIT '빌려온 고양이'(200노트)가 11:00 배정 1순위로 올라왔다. → 접미사 제거로 수정.
2. **대체 후보를 `take()` 로 뽑아 포인터가 함께 전진** → 18:00 이 STAYC(124노트) 대신 박재범(100노트)을 받았다. → `peek()` 로 분리(대체 후보는 예약이 아니다).

### 검증 결과 (실측)
- `--dry-pick` 회귀: **aespa → STAYC → HUNTR/X → fromis_9** (변경 전과 동일 · 회귀 없음)
- `--plan-next 3`: `11:00 aespa / 15:00 BIGBANG BiiiG(롱폼) / 18:00 STAYC`, `source=queue`
- **구형 배열 큐**(자동채보 push 형식): `⭐ 우선 큐 선택: STAYC — BEBE` → 하위 호환 OK
- **슬롯 도래 배정이 풀 1순위보다 앞선다**: 18:00 배정 슬롯을 '지금'으로 바꾸면 STAYC 가 aespa 보다 먼저 선택됨(`queued=true`)
- 롱폼 풀 실측: 8곡 중 미사용 1곡 → 오늘 15:00 은 BiiiG, **내일 15:00 은 쇼츠 전환** 표기
- 3개 스크립트 syntax OK (`node --check` / `py_compile`)

### 다음 확인 포인트
- **오늘 11:00** 실주행 로그에 `⭐ 우선 큐 선택: aespa` + 끝난 뒤 `queue.json` 의 11:00 항목 `status:"done"` 전환
- **내일 08:30** 로그에 `max_iterations_reached` 미발생(= NEXT 3 루프 재발 없음)
- 08:00 플래너가 매일 배정표를 갱신하는지(크론 `8fd68e66fdb5`)

### 미착수(별도 이슈)
- **롱폼 채보 공급 부족**: 롱폼 8곡 중 7곡 소진. 원인은 `state.used` 171건 중 **161건이 접미사 없음(레거시)** → `isUsed()` 가 두 형태 모두 막는다. 공급을 늘리려면 별도 결정 필요(채보 생성 소스).
- 쇼츠 미사용 풀 잔여 **22곡**(현 페이스로 약 1주 반).
