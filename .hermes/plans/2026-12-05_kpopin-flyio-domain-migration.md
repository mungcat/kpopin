# K-pop'in — Fly.io 이전 + 도메인 연결 계획

- 날짜: 2026-12-05 (종호님 요청)
- 대상 리포: `C:/my_apps/BMStube` (브랜치 `local-beta`, **미커밋 변경 다수** — 이전은 작업트리 그대로 배포)
- 현재: 로컬 8080 + Tailscale Funnel → `https://sing.tail8e6e1a.ts.net` (집 PC가 켜져 있어야 함)
- 목표: **집 PC 없이 상시 구동** + 내 도메인 + https 자동

---

## 1. 확정 사항 (2026-12-05 질의응답)

| # | 항목 | 결정 |
|---|---|---|
| ① | 호스팅 | **Fly.io 도쿄(nrt) + 붙박이 디스크 1GB** |
| ② | 도메인 | **`kpopin.fly.dev` (무료, 자동 https)로 고정.** 도메인 구매 안 함 → 추가 비용 0원 (2026-12-05 종호님 결정) |
| ③ | 옛 공유링크(ts.net) | **미정** — Task 9에서 선택 (안 해도 서비스는 정상) |
| ④ | 자동화(채보 자동 등록 크론 등) | **이번엔 서비스만.** 자동화 이전은 Phase 2 (별도 계획) |

> ⚠️ Fly.io는 신규 가입 시 **카드 등록 필요**(2시간 트라이얼 후 과금). 무료 플랜 없음.

---

## 2. 정찰 결과 (왜 이 방식이어야 하는가)

### 2-A. 현재 구조
- pnpm 모노레포. `artifacts/rhythm-game`(React+Vite 프론트) + `artifacts/api-server`(Express 5) + `lib/db`(`node:sqlite`)
- **서버 1대가 전부 서빙**: 정적 프론트 + `/api/*` + `/s/:id`(공유 OG 페이지) + `/pub/*`(발행 임시파일)
- **데이터는 `<repo>/data` 한 폴더에 전부**:
  - `bms.db` (4.9MB · 채보 270 · 점수 81 · 방문 2277)
  - `unreleased_manage.json` (관리목록 = 배포전/공개 진실원본)
  - `pub/autochart/*.json` (앱이 재생하는 채보 파일) · `pub/mv` · `pub/callback.html`
  - `transplant_report.json` · `manage_logs/`
- 음악·영상은 **유튜브 임베드** → 서버에 미디어 파일 0개 → 트래픽·저장 비용 거의 없음
- **필수 조건 2개**: ① **Node 24** (`node:sqlite` 내장 모듈) ② **쓰기 가능한 붙박이 디스크** (SQLite 파일)
- 배포 설정 **없음**: `Dockerfile`·`fly.toml` 없음. `.replit`만 있음(postgres 언급은 코드와 무관한 레거시)

### 2-B. 다른 후보가 안 되는 이유 (2026-12 기준 확인)
| 후보 | 탈락/보류 사유 |
|---|---|
| Render 무료 | 무료 웹서비스는 **디스크가 휘발성** → 재시작·슬립마다 SQLite 소실. 무료 DB도 **30일 만료**. 이 앱엔 무료로 불가 |
| Railway 무료 | **무료 플랜에선 내 도메인 연결 불가**. 도메인 쓰려면 Hobby $5/월 (2순위 대안) |
| Cloudflare Workers + D1 | 디스크가 없고 `node:sqlite`를 못 씀 → Express API를 Hono로, DB 접근을 D1로 **재작성** 필요. 월 $0이지만 공사 큼 |
| **Fly.io** | **컨테이너 + 붙박이 디스크** → 코드 거의 그대로. 도쿄 리전 = 한국에서 가장 가까움 ⭐ |

### 2-C. 비용 (환율 1 USD = 1,318원 · 2026-12-05 기준)

| 항목 | 금액 |
|---|---|
| Fly 머신 `shared-cpu-1x` 512MB · 도쿄 · 상시 | **월 $4.98 → 약 6,600원/월** (연 $59.72 → 78,700원) |
| (절약안) 같은 머신 256MB | 월 $3.01 → 약 4,000원/월 (연 47,700원) |
| 붙박이 디스크 1GB | 월 $0.15 (위 금액에 포함) |
| 나가는 트래픽 | 거의 $0 (첫 로딩 gzip 약 200KB/명) |
| 도메인 `kpopin.app` (Cloudflare, 선택) | 첫해 $8.20 → **10,800원** / 갱신 연 $14.20 → 18,700원 |
| **합계 — 도메인 없이 (추천 시작점)** | **월 약 6,600원 (연 78,700원)** |
| **합계 — 도메인 포함 1년차** | **89,500원** (2년차부터 97,400원/년) |

### 2-D. 도메인
- **무료**: Fly는 앱마다 `앱이름.fly.dev` 주소 + https 인증서를 **자동 발급** → `kpopin.fly.dev` (앱 이름이 전 세계 유일해야 함)
- **커스텀**: Cloudflare Registrar에서 `kpopin.app` (조회 결과 등록 가능) · `.kr`·`.dev`도 가능 · `.com`은 이미 남이 씀
- 코드에 이미 기본값 `https://kpopin.app` 이 박혀 있음(`charts.ts:98`) → `kpopin.app`이 코드와 가장 잘 맞음
- ⚠️ Cloudflare에서 도메인을 사면 **DNS도 Cloudflare 필수**. Fly 인증서 발급을 위해 그 레코드는 **프록시 끄기(DNS only)** 로 넣어야 함

### 2-E. 코드에서 손봐야 하는 곳 (2곳뿐)
1. `artifacts/api-server/src/routes/manage.ts:358-359` — `https://sing.tail8e6e1a.ts.net` **하드코딩** → 환경변수로
2. `artifacts/api-server/src/routes/charts.ts` — 기존 발행곡 `share_url`에 옛 오리진이 박혀 있음
   - 새로 발행하는 곡은 `window.location.origin`/요청 오리진을 쓰므로 **자동으로 새 도메인**이 박힘 ✓
   - `isLocalOrDummyOrigin()`은 `ts.net`을 로컬/더미로 보지 않음 → **기존 270곡은 자동 치환 안 됨** (Task 9, 선택)

> ✅ **경로는 손댈 필요 없음.** 앱은 데이터를 `path.resolve(__dirname, "../../../data")` = `<repo>/data`로 찾는다. 컨테이너에서 `WORKDIR=/app`이면 자동으로 `/app/data`가 된다 → 볼륨을 `/app/data`에 붙이면 끝.

---

## 3. 변경 설계

### 3-A. 새 파일 3개
- `Dockerfile` — 빌드(프론트+API) → 실행 2단계
- `.dockerignore` — `data/`(사용자 데이터), `.git`, `node_modules`, `.env` 제외
- `fly.toml` — 도쿄, 상시 1대, 볼륨 `/app/data`, 헬스체크 `/api/healthz`

### 3-B. 코드 수정 1곳
`artifacts/api-server/src/routes/manage.ts` — 하드코딩 주소를 `process.env.PUBLIC_BASE_URL` 로

### 3-C. 데이터 이전
WAL 체크포인트 → `data/` 폴더 tar → Fly 볼륨에 업로드 → **개수 대조**(270곡)

---

## 4. 작업 순서

### Task 0 — 안전 준비 (로컬)
**목표:** 옮기기 전에 원본을 굳히고 백업한다.

**Step 1. 로컬 베타 정지**
```powershell
powershell -ExecutionPolicy Bypass -File C:\my_apps\BMStube\scripts\beta-down.ps1
```
(터널도 함께 내려간다 → 이 시점부터 ts.net 접속 불가. 되돌릴 땐 `beta-up.ps1`)

**Step 2. WAL 체크포인트** (안 하면 최근 변경이 `-wal`에 남아 유실됨)
```bash
cd /c/my_apps/BMStube
node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';const d=new DatabaseSync('C:/my_apps/BMStube/data/bms.db');d.exec('PRAGMA wal_checkpoint(TRUNCATE)');console.log(d.prepare('select count(*) c from charts').get());"
```
**기대:** `{ c: 270 }`

**Step 3. 백업**
```bash
cd /c/my_apps/BMStube
tar -czf "$LOCALAPPDATA/Temp/kpopin-data-20261205.tgz" -C data bms.db unreleased_manage.json transplant_report.json pub manage_logs
ls -lh "$LOCALAPPDATA/Temp/kpopin-data-20261205.tgz"
```
**기대:** 파일 생성, 수 MB

---

### Task 1 — `.dockerignore` 작성
**파일:** `C:/my_apps/BMStube/.dockerignore` (신규)

```
node_modules
**/node_modules
**/dist
.git
.hermes
plans
logs
backups
.tools
attached_assets
data
.env
.env.local
*.log
```
> `data`를 제외하는 이유: 사용자 데이터는 **이미지가 아니라 볼륨**에 있어야 한다. 이미지에 넣으면 배포할 때마다 옛 데이터로 되돌아간다.

---

### Task 2 — `Dockerfile` 작성
**파일:** `C:/my_apps/BMStube/Dockerfile` (신규)

```dockerfile
# ---------- 1) 빌드 ----------
FROM node:24-bookworm-slim AS build
RUN npm i -g pnpm@9.15.9
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @workspace/rhythm-game run build
RUN pnpm --filter @workspace/api-server run build

# ---------- 2) 실행 ----------
FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /app/data
EXPOSE 8080
WORKDIR /app/artifacts/api-server
CMD ["node", "--enable-source-maps", "dist/index.mjs"]
```

**설명 (왜 이렇게 하는지)**
- `node:24` — `node:sqlite`가 플래그 없이 동작하는 버전. **25는 쓰지 말 것**(corepack 제거 등 변화)
- 프론트 빌드 스크립트가 `scripts/gzip-dist.mjs`까지 돌려 **`.gz` 사전 압축본**을 만든다(첫 로딩 52% 절감). 서버는 `.gz`가 없으면 원본을 내려주므로 실패해도 안 깨짐
- `pnpm install` 뒤 `lib/*`를 따로 빌드할 필요 없음 — `@workspace/db`·`@workspace/api-zod`가 `exports: "./src/index.ts"`로 **소스 직결**이고 esbuild가 번들함
- 실행 스테이지 `WORKDIR=/app/artifacts/api-server` → 번들 안 `__dirname`이 `.../api-server/dist`가 되어 `../../../data` = `/app/data`, `../../rhythm-game/dist/public` = 프론트 빌드 산출물 ✅

**⚠️ 만약 `pnpm install`이 실패하면**
- `@rollup/rollup-win32-x64-msvc` 등 Windows 전용 devDependency 때문에 실패하면 → `RUN pnpm install --frozen-lockfile --config.strict-peer-dependencies=false` 또는 해당 항목을 `optionalDependencies`로 옮긴다
- `minimumReleaseAge` 관련 실패(신규 패키지) → **설정을 끄지 말고** 문제 패키지만 `minimumReleaseAgeExclude`에 추가
- Docker 데스크톱은 이 PC에 **없음** → 로컬 빌드 테스트 대신 `fly deploy --remote-only`(Fly 빌드 서버에서 빌드)를 쓴다

---

### Task 3 — flyctl 설치 + 앱 생성
**Step 1. 설치 (PowerShell)**
```powershell
iwr https://fly.io/install.ps1 -useb | iex
$env:PATH = "$env:USERPROFILE\.fly\bin;$env:PATH"
fly version
```
**Step 2. 로그인** (브라우저 열림 → 카드 등록)
```powershell
fly auth login
```
**Step 3. 앱 생성 (배포 없이)** — 이름이 유일해야 함
```powershell
cd C:\my_apps\BMStube
fly launch --no-deploy --name kpopin --region nrt
```
**기대:** `fly.toml` 생성. (이미 `kpopin`이 선점됐으면 `kpopin-app` 등으로 바꾸고 뒤 단계의 주소도 함께 바꾼다)

---

### Task 4 — `fly.toml` 정리 + 볼륨 생성
**Step 1. `C:/my_apps/BMStube/fly.toml` 을 아래로 교체**
```toml
app = "kpopin"
primary_region = "nrt"

[build]

[env]
  PORT = "8080"
  DB_PATH = "/app/data/bms.db"

[http_service]
  internal_port = 8080
  force_https = true
  auto_stop_machines = false      # 상시 구동 (리듬게임은 콜드스타트 없어야 함)
  auto_start_machines = true
  min_machines_running = 1
  processes = ["app"]

  [[http_service.checks]]
    interval = "15s"
    timeout = "3s"
    grace_period = "10s"
    method = "GET"
    path = "/api/healthz"

[[mounts]]
  source = "bms_data"
  destination = "/app/data"

[[vm]]
  size = "shared-cpu-1x"
  memory = "512mb"
```
**Step 2. 볼륨 생성**
```powershell
fly volumes create bms_data --region nrt --size 1
```
**기대:** `Created volume bms_data`

> ⚠️ **볼륨은 머신 1대에만.** 여러 대에 붙이면 SQLite가 깨진다 → 자동 확장(`fly scale count`) 금지.

---

### Task 5 — 비밀값 등록
```powershell
fly secrets set `
  BETA_INVITE_CODE="<현재 .env 값>" `
  BETA_SUBMIT_CODES="<현재 .env 값>" `
  PUBLIC_BASE_URL="https://kpopin.fly.dev"
```
**기대:** `Secrets are staged for the first deployment`
> `.env`는 이미지에 넣지 않는다(`.dockerignore`). 값은 `C:\my_apps\BMStube\.env` 에서 복사.

---

### Task 6 — 첫 배포 + 무료 주소 확인
```powershell
cd C:\my_apps\BMStube
fly deploy --remote-only
fly status
curl.exe -I https://kpopin.fly.dev
```
**기대:** `https://kpopin.fly.dev` → `200`, 인증서 자동 발급, 앱이 뜸(아직 **채보 0곡** — 다음 Task에서 채움)

---

### Task 7 — 데이터 이전 (여기가 제일 중요)
**Step 1. 업로드**
```powershell
fly ssh sftp shell
> put C:/Users/djzxcq/AppData/Local/Temp/kpopin-data-20261205.tgz /app/seed.tgz
> bye
```
**Step 2. 볼륨에 풀기**
```powershell
fly ssh console -C "sh -c 'cd /app/data && tar -xzf /app/seed.tgz && rm /app/seed.tgz && ls -la'"
```
**Step 3. 재시작**
```powershell
fly apps restart kpopin
```
**Step 4. 개수 대조 (필수)**
```powershell
curl.exe https://kpopin.fly.dev/api/healthz
```
**기대:** `"charts": 270` · `"exists": true`
**Step 5. 눈으로 확인** — 폰(LTE)에서 `https://kpopin.fly.dev` 접속 → 홈 곡 목록 270곡, 아무 곡이나 플레이, 결과 화면까지

> ⚠️ Task 6~7 사이에 사이트가 **빈 채보 상태로 잠깐 노출**된다. 순서를 붙여서 하고, 채보 업로드는 시딩 끝난 뒤에만.

---

### Task 8 — 커스텀 도메인 연결 (보류 · 나중에 원할 때만)
> 2026-12-05 결정: **도메인 구매 안 함.** 무료 `kpopin.fly.dev` 로 고정. 아래는 나중에 마음 바뀌면 쓰는 절차.
**Step 1. 도메인 구매 (브라우저)**
Cloudflare 대시보드 → **Domain Registration → Register Domains** → `kpopin.app` 검색 → 구매 ($8.20/년)
→ Cloudflare가 nameserver까지 자동 설정

**Step 2. Fly가 준 IP 확인**
```powershell
fly ips list
```

**Step 3. Cloudflare DNS 레코드 추가**
- `A` · name `@` (또는 `kpopin.app`) · content `<Fly IPv4>` · **Proxy status = DNS only (주황 구름 끄기)**
- `AAAA` · name `@` · content `<Fly IPv6>` · **DNS only**
> 주황 구름(프록시)을 켜면 Fly가 인증서를 못 받아 https가 깨진다.

**Step 4. 인증서 발급**
```powershell
fly certs add kpopin.app
fly certs show kpopin.app      # Status: Issued 확인 (수 분 소요)
```

**Step 5. 주소 전환 + 확인**
```powershell
fly secrets set PUBLIC_BASE_URL="https://kpopin.app"
curl.exe -I https://kpopin.app
```
**기대:** `200`, 인증서 정상, 폰에서 접속 OK

---

### Task 9 — 옛 공유링크(ts.net) 처리 (선택)
- **(A) 안 함** — 이미 뿌린 ts.net 링크는 죽는다. 새 링크부터 새 도메인.
- **(B) DB 주소 일괄 치환** — 기존 270곡 `share_url`의 **앞부분(오리진)만** 교체. `?chart=<base64>` 본문은 그대로라 손상 없음.
  ```bash
  node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';const d=new DatabaseSync('C:/my_apps/BMStube/data/bms.db');console.log(d.prepare(\"select count(*) c from charts where share_url like '%tail8e6e1a%'\").get());"
  ```
  (대상 개수 확인 → 원격 볼륨의 DB에 같은 UPDATE 1회 → `fly apps restart`)
- **(C) 한동안 집 PC에서 넘겨주기** — `beta-up.ps1`로 ts.net을 계속 띄워두고, 그 서버가 새 도메인으로 302 리다이렉트만 하게 함. PC를 계속 켜야 하므로 임시방편.

> 추천: **(B)**. 본문이 안전하고 한 번이면 끝난다. 다만 "지시 범위만" 원칙에 따라 **실행 전 확인** 받는다.

---

### Task 10 — 컷오버 정리
- [ ] 폰·PC에서 `https://kpopin.fly.dev`(또는 새 도메인) 정상 동작
- [ ] 채보 270곡 · 점수 랭킹 · 주간 랭킹 · 공유 링크(`/s/:id`) 확인
- [ ] `fly logs` 에러 없음
- [ ] 로컬 `beta-up.ps1`은 **당분간 켜지 않는다**(동시에 두 곳이 DB를 쓰면 갈라짐)
- [ ] 자동화(21:30 채보 등록 크론)는 **아직 로컬 DB를 본다** → 새 곡 자동 등록이 서비스에 반영되지 않음 → **Phase 2 과제**로 등록

---

## 5. 롤백 (언제든 원상복구)
- Fly 앱·볼륨은 그대로 두고, 집 PC에서 `powershell -ExecutionPolicy Bypass -File C:\my_apps\BMStube\scripts\beta-up.ps1` 만 실행하면 **ts.net으로 즉시 복구**
- 이전 직전 백업본: `%LOCALAPPDATA%\Temp\kpopin-data-20261205.tgz`
- Fly 쪽을 지우려면: `fly apps destroy kpopin` (볼륨 포함 삭제 — 지우기 전 볼륨 스냅샷 확인)

## 6. 리스크 / 주의
| 리스크 | 대응 |
|---|---|
| 볼륨을 여러 머신에 붙여 SQLite 깨짐 | 머신 1대 고정, 자동확장 금지 |
| 배포 시 `data/`가 이미지에 섞여 옛 데이터로 되돌아감 | `.dockerignore`에 `data` 필수 |
| 시딩 전 채보 업로드 → 덮어써서 사라짐 | Task 7 시딩 **먼저**, 업로드는 그 뒤 |
| 최근 변경이 `-wal`에 남아 유실 | Task 0 Step 2 체크포인트 필수 |
| 두 곳(로컬·Fly)이 같은 데이터를 각자 수정 → 갈라짐 | 컷오버 후 로컬 서버 켜지 않기 |
| 자동 등록 크론이 로컬 DB에만 씀 | Phase 2에서 이전 (이번 범위 아님) |
| Fly는 무료 플랜 없음 → 카드 등록 필요 | 월 약 $5 예상, 사용량 알림 설정 권장 |

## 7. Phase 2 (이번 범위 아님 — 나중에)
1. 자동화 이전: 채보 자동 등록(21:30), 스킵·썸네일 파이프라인 등이 **원격 서버 DB**를 쓰도록
2. DB 자동 백업: `fly ssh` + `scripts/backup-db.mjs` 를 주기 실행(Fly cron 또는 로컬 크론)
3. 프론트 정적 자산을 CDN으로 분리(현재는 단일 서버 서빙 — 지금 트래픽에선 불필요)

---

## 8. 참고 — 다른 운영 중인 앱도 같이 올릴 수 있나? (2026-12-05 문의)

**결론: 가능하다. 단 "한 머신에 몰아넣기"와 "앱을 따로 만들기"는 비용이 다르다.**

### Fly의 과금 원리 (중요)
Fly는 **앱 개수가 아니라 "머신에 배정한 자원"으로 과금**한다. 그리고 Fly 머신은 도커 컨테이너가 아니라 **통짜 VM**이라, 한 머신 안에 프로그램을 여러 개 돌릴 수 있다.

| 방법 | 머신 수 | 비용 | 비고 |
|---|---|---|---|
| A. **한 이미지에 여러 앱 묶기** (supervisor/스크립트로 동시 실행) | **1대** | **한 값** (512MB면 월 6,600원, 1GB면 약 11,500원) | 절약 최고. 관리 복잡, 하나 죽으면 같이 영향 |
| B. `[processes]` 프로세스 그룹 (한 앱 안에 여러 프로세스) | **프로세스마다 1대** | 각각 과금 | 격리됨·따로 확장 가능. **절약 아님** |
| C. 앱을 각각 만들기 (`fly launch` 여러 번) | 앱마다 1대 | 각각 과금 | 가장 깔끔, 가장 비쌈 |

### 같이 올릴 만한 후보 (이 PC에서 돌고 있는 것)
- `budget_manager` (Python + `web/`) — 가계부 대시보드 → 서버형 앱이라 후보
- `stock_sim_m1` (Dockerfile 있음, `main.py` + `telegram_bot.py`) — 후보
- `ow-fix`(배치 스크립트) · `kpopin-oss`(코드 사본) → **서버에 올릴 대상 아님**

### ⚠️ 주의
- **512MB에 여러 앱 몰면 메모리 부족(OOM) 위험.** Fly 공식 사례에도 "여러 서비스 돌리면 512MB로는 OOM 나서 1GB로 올렸다"고 나온다. 묶을 거면 **1GB (월 $8.76 ≈ 11,500원)** 권장.
- 앱마다 쓰는 포트가 달라야 하고, 앞에 리버스 프록시(예: Caddy)를 둬서 경로/서브도메인으로 나눠야 한다 → **작업량이 늘어난다.**
- SQLite를 쓰는 앱을 여러 개 올리면 볼륨 마운트 경로를 앱별로 분리해야 한다(`/app/data/kpopin`, `/app/data/budget` 등).
- 가계부는 **아내분이 쓰는** 서비스라, 옮기는 순간 잠깐이라도 끊기면 안 된다 → 별도 계획으로 분리해서 진행 권장.

### 다른 선택지 — "여러 앱 한 값"이 목적이면 VPS가 더 맞다
- **VPS 1대 + 도커 컴포즈** (월 $5~6, 예: Oracle Cloud Always Free ARM 4코어/24GB면 무료) → 앱을 몇 개든 올리고 서브도메인으로 나눔
- 대신 **직접 관리**: OS 업데이트, 인증서(Caddy/nginx), 방화벽, 장애 대응을 우리가 해야 함
- 정리: **한두 개면 Fly(관리 0), 여러 개를 싸게 몰려면 VPS(관리 부담)**

> 이번 범위: **케이팝인만.** 다른 앱 이전은 위 내용 확인 후 별도 계획으로.
