# K-pop'in

> 브라우저에서 바로 즐기는 K-pop 리듬게임. 유튜브 MV 링크를 붙여넣으면 채보가 생기고, 손가락(또는 키보드)으로 바로 칩니다.

K-pop'in은 **설치 없이 브라우저에서 도는 리듬게임**입니다.
좋아하는 K-pop 뮤직비디오를 골라 플레이하고, 마음에 들면 직접 채보를 고쳐서 공유할 수 있습니다.

---

## 주요 기능

- **유튜브 링크 → 플레이**: MV 주소만 넣으면 영상과 함께 리듬게임이 시작됩니다.
- **5키 / 7키** 모드, 판정·콤보·랭크(S/A/B…) 표시
- **채보 에디터**: 노트 배치·타이밍 보정·구간 복사, 브라우저에서 바로 편집
- **랭킹**: 곡별 콤보/정확도 순위, 주간 인기 차트
- **추천(👍)·즐겨찾기**: 곡당 하루 1회 추천, 즐겨찾기는 토글
- **베타 게이트**: 초대코드로 편집·발행 권한 구분 (조회·플레이는 자유)

## 기술 스택

- **프론트엔드** `artifacts/rhythm-game` — React + TypeScript + Vite + Tailwind
- **백엔드** `artifacts/api-server` — Express + TypeScript (정적 프론트도 함께 서빙)
- **DB** SQLite (`data/bms.db`) — 파일 기반, 단일 인스턴스 전제
- **모노레포** pnpm workspaces (`shared`/`lib` 공용 타입 공유)

```
artifacts/
  rhythm-game/    # 프론트엔드 (Vite SPA)
  api-server/     # 백엔드 API + 프론트 정적 서빙
lib/, shared/     # 공용 코드·타입
scripts/          # 운영/빌드/배포 스크립트
data/             # 런타임 데이터 (git 제외: DB·채보 JSON·관리목록)
```

## 시작하기

**요구사항**: Node.js 20+, pnpm 9+

```bash
pnpm install

# 프론트엔드 빌드 (dist/public 생성)
pnpm --filter @workspace/rhythm-game run build

# 백엔드 빌드 + 실행 (기본 포트 8080)
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/api-server run start
```

브라우저에서 `http://localhost:8080` 접속.

개발 중에는 프론트만 따로 띄울 수 있습니다.

```bash
pnpm --filter @workspace/rhythm-game run dev   # Vite dev server
```

### 환경변수

`.env.example`를 복사해 `.env`를 만들고 채웁니다. (`.env`는 커밋 금지)

- `PORT` — 서버 포트 (기본 8080)
- `DB_PATH` — SQLite 파일 경로 (예: `data/bms.db`)
- `BETA_INVITE_CODE` — 베타 초대코드 (쉼표로 여러 개)
- `BETA_INVITE_CODES` — (선택) 추가 코드 목록

## 데이터에 대해

`data/`는 **런타임 데이터**라 저장소에 포함되지 않습니다.

- `data/bms.db` — 채보·점수·추천 등 SQLite DB
- `data/pub/autochart/*.json` — 발행된 채보 JSON
- `data/unreleased_manage.json` — 배포 전 채보 관리 목록

백업은 `scripts/backup-db.mjs`를 사용하세요.

## 배포 메모

- 프론트 빌드 결과를 **백엔드가 같은 포트에서 서빙**하는 구조입니다 (단일 포트).
- SQLite를 쓰므로 **영구 디스크 + 단일 인스턴스**가 필요합니다. (오토스케일·다중 인스턴스 부적합)
- HTTPS·도메인은 앞단 리버스 프록시나 터널(Tailscale Funnel 등)로 붙입니다.
- 오리진(도메인)이 바뀌면 초대 링크·공유 링크를 재발급해야 합니다.

## 라이선스

[MIT](LICENSE) © 2026 jongho shin

## 면책

K-pop'in은 팬이 만든 비공식 프로젝트로, 어떤 기획사·아티스트와도 제휴 관계가 없습니다.
영상은 유튜브 임베드로 재생되며, 곡·영상의 권리는 각 권리자에게 있습니다.
