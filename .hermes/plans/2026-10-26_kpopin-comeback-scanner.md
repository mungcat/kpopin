# K-pop'in 컴백 소식 스캐너 + 컴백 연동 (2026-10-26)

**요청(종호님)**: *"지수 리센느 컴백한다니깐 큐에 넣어서 티저말고 신곡공개하면 그렇게하고,
신뢰할수있을만한 사이트에서 컴백소식을 스캔해서 앞으로 만들걸 리스트업한다면 좋을텐데?"*

## 1. 확정된 설계 (질문 5개 답변)
| 항목 | 결정 |
|---|---|
| 소스 | **3중 + 신뢰도 표시** = ① 공식 공지(YouTube 공식 티저/예고) ② 캘린더 사이트 ③ 국내 언론 |
| 알림 시점 | **21:00 자동채보 후보 메시지 상단에 합쳐서** (별도 아침 알림 없음) |
| 감시 범위 | **등록된 관심 아티스트 우선 + 걸그룹 전체** |
| 파이프라인 연동 | **D-day~D+7 우선 검색 강화 + 신곡 공개 확인 시 큐 자동 등록** |
| 저장/표시 | `state/kpopin_comebacks.json` + 21:00 메시지 상단 '예정 컴백' 2~3줄 |

## 2. 아키텍처
```
kpopin_comebacks.py  (신규 스캐너, 111초/실행)
  ├─ ① official_signals()  : YouTube 검색 "아티스트 티저/예고" → is_official() 통과분만 채택
  │                          (kpopin_autochart 의 search_ids/yt_videos/is_official 재사용 = 단일 진실원)
  ├─ ② calendar_hits()     : kpopofficial.com/kpop-comebacks + kprofiles.com/<월>-kpop-comebacks…
  │                          ⚠️ 날짜는 "아티스트 바로 앞의 날짜 앵커(섹션 헤더·날짜 뱃지)"에 배정
  ├─ ③ news_hits()         : Google News RSS "<아티스트> 컴백" (hl=ko&gl=KR) — 제목에 '컴백' 신호 필요
  └─ scan() → state/kpopin_comebacks.json  (20시간 캐시)

kpopin_autochart.py (기존 파이프라인 수정)
  ├─ comeback_store()/comeback_active()  : 위 JSON 로드(20h 캐시), 없으면 in-process 스캔
  ├─ collect()  : 컴백 창(D-1~D+7) 아티스트에 "신곡 무대·컴백 무대·M/V·챌린지·신곡" 추가 검색(src=⭐컴백:<아티스트>)
  ├─ queue_comeback_releases() : 신곡 공개분(티저·예고 제외)을 우선 큐에 자동 등록
  └─ cmd_daily() : 출력 JSON 에 comebacks / recent_comebacks / comeback_queued 추가
```

## 3. 데이터 스키마 (`state/kpopin_comebacks.json`)
```json
{"generated":"...","window_days":45,"count":12,"upcoming_count":7,
 "items":[{"artist":"RESCENE","aliases":["RESCENE","리센느"],"date":"2026-11-03",
   "confidence":"확정|임박|예정|소식","title":"1st Mini Album – ETERN","priority":true,
   "released":false,"days_until":8,
   "sources":[{"type":"캘린더|언론|공식","name":"kpopofficial","url":"…","date":"…","title":"…"}],
   "teaser":["<vid>"]}]}
```
신뢰도 규칙: **서로 다른 성격의 소스 2종 이상이 같은 날짜를 지지 = 확정**, 1종 = 예정,
공식 티저 7일 내 = 임박, 날짜 없이 소식만 = 소식.
`released:true`(이미 발매)는 메시지에서 제외(JSON엔 남겨 이력으로 사용).

## 4. 실측 검증 (2026-10-26 06:5x)
- 스캔 111초 / 12건 (예정 7건)
- ⭐ RESCENE **2026-11-03 확정** (캘린더+언론 4건+공식) ← 뉴스 교차확인: JTBC·디스패치 "11월 3일 컴백, 미니 4집"
- ⭐ JISOO **2026-10-30 예정** 'ADDICTED' ← 웹 교차확인: 블리수(BLISSOO) 공식 "10월 30일 오전 8시 디지털 싱글" ✓ 날짜 정확
- ILLIT 2026-10-26 확정 'BREAK EVEN' / H1-KEY 2026-11-13 확정 '언빌리버블' / LNGSHOT 2026-11-10 확정
- 이미 발매(제외 처리 확인): NiziU 9/28, NMIXX 10/19, BABYMONSTER·MEOVV·UNIS 10/23
- 큐 자동 등록 로직: 가짜 후보(M/V + 티저)로 테스트 → **M/V만 등록, 티저 제외** ✓

## 5. 하면서 고친 함정 (재발 방지)
1. **캘린더 날짜 오염**: 아티스트 주변 ±N자를 긁으면 **옆 항목 날짜**를 물어온다
   (실측: 지수의 날짜로 ME:I의 'October 30th'가 잡힘) → **앞쪽 날짜 앵커 배정**으로 수정.
   발매명도 같은 오염이 있다(실측: IVE 행에 다른 항목의 'Digital Single – Insomnia') →
   **공식 티저 → 언론 따옴표 → 캘린더** 순으로 신뢰도를 낮춰 배치.
2. **kpopping.com/calendar 는 스크립트 접근 시 403** (에이전트 웹도구로는 읽힘) →
   캘린더 소스에서 제외하고 kpopofficial·kprofiles 로 대체.
3. **공식 티저 미탐지**: 지수 티저 채널 = BLISSOO(개인 레이블)가 `OFFICIAL_CH` 에 없었음 →
   `blissoo`·`abd`·`tuide` 추가 (자동채보 선곡에도 동시에 이득).
4. **성별 오분류**(같은 날 별건): 채널명만 보던 `is_girlgroup` → 설명까지 스캔하는
   `gender_of(channel,title,desc)` + 남돌 목록 + 불명='etc'(중립).
5. **importlib/-m 경유 시 형제 모듈 import 실패** (`No module named 'kpopin_comebacks'`) →
   `kpopin_autochart.py` 상단에 `sys.path.insert(0, 스크립트 폴더)` 추가.
6. **발매명은 반드시 따옴표/대괄호로 감싼 토큰만** 채택 — 아니면 헤드라인 조각('기세 잇나', '체포하겠어 (You')이 섞인다.
   공식 티저 `[PULSE]` 같은 대괄호 토큰이 가장 정확(실측: RESCENE 앨범 = PULSE — 캘린더의 'ETERN'은 오염이었음).

## 6. 남은 작업 / 참고
- [ ] 21:00 크론 스크립트(`kpopin_daily_candidates.py`) 경유 실행에서 `comebacks` 필드 실측 확인 (첫 발화 2026-10-26 21:00)
- [ ] JISOO 'ADDICTED'(10/30) 발매 후 **쇼츠/무대 클립 자동 후보 진입** 여부 확인
      (지수 선공개 'CLICK' 9/4 은 아직 채보 없음 → 같은 누락이 반복되면 우선검색 쿼리 보강 필요)
- [ ] 캘린더 발매명 파서는 best-effort — 이상하면 `sources[].title`(언론 제목)을 신뢰
- 되돌리기: `kpopin_comebacks.py` 삭제 + `kpopin_autochart.py` 에서 `comeback_*` 호출 3곳 제거
  (collect 검색블록 / collect 반환부 / cmd_daily 페이로드)
