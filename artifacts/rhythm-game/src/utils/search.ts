/**
 * 🔎 곡 검색 — 한글·영문·폰 입력 모두 되게 (2026-11-29 종호님 신고:
 *   *"플레이리스트탭에 곡검색하면 아티스트 한글 영어 폰용검색도 잘안되고 있는 곡도 잘안되는 느낌임 코르티스 cortis 둘다 검색안됨"*)
 *
 * 왜 안 됐나
 *  ① 기존 검색은 `title.toLowerCase().includes(q)` 뿐 — 공백·기호·자모 차이에 취약
 *     (폰 IME 가 자모를 분리해 넣으면(NFD) '코르티스' 매칭 실패 · '룩스앤킬' vs 'Looks Can Kill' 실패)
 *  ② 아티스트 **한글↔영문 별칭**이 없어 '에스파'로 aespa 곡, '아이브'로 IVE 곡을 못 찾음(DB artist 는 영문)
 *  ③ 검색 결과에 카테고리 필터(5K/7K · 롱폼/숏폼)가 AND 로 걸려 **필터가 켜져 있으면 있는 곡이 숨음**
 *     → 이건 검색을 고쳐도 안 없어지므로 PlaylistView 에서 "필터 때문에 N곡 숨김" 안내 + 해제 버튼을 띄운다.
 */

/**
 * 정규화 — 소문자 + NFKC(자모 분리 입력 → 완성형) + 영숫자/한글만 남김(공백·기호·괄호 제거).
 *  · 'NewJeans (뉴진스)' → 'newjeans뉴진스'
 *  · 'Looks Can Kill' → 'lookscankill'
 */
export function normSearch(s: string): string {
  return String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^0-9a-z\uac00-\ud7a3]/g, "");
}

/** 검색어 → 토큰(공백 기준 분리 후 각각 정규화). 여러 단어는 **AND**(순서 무관) */
export function searchTokens(q: string): string[] {
  return String(q ?? "")
    .trim()
    .split(/\s+/)
    .map(normSearch)
    .filter(Boolean);
}

/**
 * 아티스트 한글↔영문 별칭 — `skills/growth/bmstube-shorts-publish/assets/artist-tags.json`(83명)에서 생성.
 *  · 키 = DB(charts.artist) 공식 표기, 값 = 정규화된 별칭(한글 표기 등)
 *  · **팬덤명은 제외**(검색 잡음 — 'my'/'vip' 같은 2글자가 아무 곡이나 잡았다)
 *  · 2자 한글('지코'·'비비')은 유지, 2자 라틴은 오탐이 많아 제외
 *  · 갱신: 새 아티스트가 늘면 이 표에 한 줄 추가(또는 생성 스크립트 재실행)
 */
const ARTIST_ALIASES: Record<string, string[]> = {
  "(G)I-DLE": ["jeonsoyeon", "soyeon", "소연", "아이들", "여자아이들", "전소연"],
  "A2O LITE": ["에이투오라이트"],
  "ALLDAY PROJECT": ["adp", "올데이프로젝트"],
  "ATEEZ": ["에이티즈"],
  "BABYMONSTER": ["베이비몬스터"],
  "BESTie": ["베스티"],
  "BIBI": ["김형서", "비비"],
  "BIGBANG": ["빅뱅"],
  "BIGBANG -": ["빅뱅"],
  "BLACKPINK": ["블랙핑크"],
  "BTS": ["bangtanboys", "방탄소년단"],
  "BTS (방탄소년단)": ["bangtanboys"],
  "Baby DONT Cry": ["베이비돈크라이"],
  "Beenzino": ["beenzino빈지노", "빈지노"],
  "BewhY": ["비와이"],
  "Billlie": ["빌리"],
  "Bruno Mars": ["브루노마스"],
  "CHAERYEONG": ["chaeryeong채령", "이채령", "채령"],
  "CHUNG HA": ["청하"],
  "CL": ["씨엘"],
  "CORTIS": ["코르티스"],
  "Crush": ["크러쉬"],
  "ENHYPEN": ["엔하이픈"],
  "EPIK HIGH X DAVICHI": ["epikhigh", "에픽하이"],
  "G-DRAGON": ["dragon", "지드래곤"],
  "GFRIEND": ["여자친구"],
  "Girls' Generation-HRS": ["hrs", "hyorisoo", "소녀시대효리수", "효리수"],
  "HUNTR/X": ["헌트릭스"],
  "HWASA": ["mamamoo", "마마무", "화사"],
  "Hearts2Hearts": ["하츠투하츠"],
  "ILLIT": ["아일릿"],
  "ITZY": ["itzy아이티지", "아이티지", "있지"],
  "IU": ["아이유", "이지은"],
  "IVE": ["아이브"],
  "IVE 아이브": ["ive", "아이브"],
  "IZ*ONE": ["아이즈원"],
  "JENNIE": ["제니"],
  "JEON SOMI": ["전소미"],
  "JIHYO": ["지효"],
  "JISOO": ["jisooblackpink", "지수"],
  "JUNG KOOK": ["정국"],
  "KO1KEYZ": ["ko1keyz코이키즈", "코이키즈"],
  "KickFlip": ["kfp", "kickflip킥플립", "킥플립"],
  "KiiiKiii": ["키키"],
  "LE SSERAFIM": ["lesserafim르세라핌", "르세라핌"],
  "LEE CHANHYUK": ["akmu", "이찬혁"],
  "MEOVV": ["미야오"],
  "MODYSSEY": ["modyssey모디세이", "모디세이"],
  "NAYEON": ["나연"],
  "NCT 127": ["nct127엔시티127", "엔시티127"],
  "NCT DREAM": ["nctdream엔시티드림", "엔시티드림"],
  "NCT WISH": ["nctwish엔시티위시", "엔시티위시"],
  "NMIXX": ["엔믹스"],
  "NewJeans": ["뉴진스"],
  "NiziU": ["니쥬"],
  "RESCENE": ["리센느"],
  "RIIZE": ["riize라이즈", "라이즈"],
  "ROSÉ": ["rose", "rosesarerosie", "로제"],
  "ROSÉ & Bruno Mars": ["rose", "rosesarerosie", "로제"],
  "Red Velvet": ["레드벨벳"],
  "SEVENTEEN": ["세븐틴"],
  "SOYEON": ["gidle", "idle", "jeonsoyeon", "소연", "전소연"],
  "SUNGHANBIN": ["성한빈"],
  "Silk Sonic LIVE 2021 😍 The Performance That BROKE The Inter": ["ive", "아이브"],
  "Song Sohee": ["송소희"],
  "Stray Kids": ["스트레이키즈"],
  "T.O.P": ["choiseunghyun", "최승현"],
  "TAEMIN": ["shinee", "샤이니", "태민"],
  "TAEYANG": ["태양"],
  "TAEYEON": ["태연"],
  "THE BOYZ": ["더보이즈", "더보이즈theboyz"],
  "TOMORROW X TOGETHER": ["txt", "투모로우바이투게더", "투바투"],
  "TUIDE": ["튜이드"],
  "TWICE": ["트와이스"],
  "YENA": ["최예나"],
  "YUNA": ["yuna유나", "유나"],
  "YUQI": ["송우기", "우기"],
  "ZEROBASEONE": ["제로베이스원"],
  "ZICO": ["koz", "지코"],
  "aespa": ["에스파"],
  "aespa 에스파": ["aespa", "에스파"],
  "fromis_9": ["프로미스나인"],
  "i-dle": ["gidle", "jeonsoyeon", "soyeon", "소연", "아이들", "여자아이들", "전소연"],
  "izna": ["이즈나"],
  "tripleS": ["트리플에스"],
  "빌리": ["billlie"]
};

/** 정규화 아티스트 → 별칭들 (역방향 인덱스) */
const ALIAS_INDEX: Record<string, string[]> = (() => {
  const out: Record<string, string[]> = {};
  for (const [artist, aliases] of Object.entries(ARTIST_ALIASES)) {
    const key = normSearch(artist);
    if (!key) continue;
    out[key] = aliases.map(normSearch).filter(Boolean);
  }
  return out;
})();

export interface SearchableChart {
  title?: string | null;
  artist?: string | null;
}

/** 곡 하나의 검색용 문자열 — 제목 + 아티스트 + **아티스트 별칭**(한글/영문) */
export function chartHaystack(c: SearchableChart): string {
  const artist = normSearch(c.artist ?? "");
  const alias = ALIAS_INDEX[artist] ?? [];
  return normSearch(c.title ?? "") + artist + alias.join("");
}

/** 토큰이 모두 포함되면 매칭(순서 무관). 토큰이 비면 항상 true */
export function matchChart(c: SearchableChart, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const h = chartHaystack(c);
  return tokens.every((t) => h.includes(t));
}

/** 아티스트명 자체(한글↔영문 별칭 포함)가 검색 토큰에 매칭되는지 — 아티스트 블록 검색용 */
export function matchArtistName(artist: string, tokens: string[]): boolean {
  if (tokens.length === 0) return false;
  const key = normSearch(artist ?? "");
  const h = key + (ALIAS_INDEX[key] ?? []).join("");
  return tokens.every((t) => h.includes(t));
}
