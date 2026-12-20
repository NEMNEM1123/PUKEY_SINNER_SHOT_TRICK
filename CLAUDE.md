# PUKEY SINNER SHOT TRICK (PSST) — Claude Code 작업 지침

림버스 컴퍼니 비수익 팬게임. 웹(HTML/CSS/JS) + Cloudflare(Pages, Workers, Durable Objects, D1).
**모든 기획은 `DESIGN.md`에 있다. 작업 전에 반드시 `DESIGN.md` 전체를 읽는다.**

## 작업 방식
- `DESIGN.md` 7장 "구현 단계"를 **1단계부터 순서대로**, 한 번에 한 단계씩 진행한다.
- 단계가 끝나면 그 단계의 "완료 기준"을 직접 확인(로컬 실행, 브라우저 확인)하고, 결과를 짧게 보고한 뒤 멈춘다. 사용자가 "다음"이라고 하면 다음 단계로 간다.
- 단계마다 커밋한다. 커밋 메시지: `stage N: <한 줄 요약>`
- **`git push`는 하지 않는다.** 푸시는 사용자가 직접 한다 (main 푸시 = Cloudflare 자동 배포).
- 기획과 다르게 구현해야 할 이유가 생기면, 먼저 사용자에게 묻는다. 묻지 않고 `DESIGN.md`와 다르게 만들지 않는다.

## 에셋 (이미 생성 완료)
- 원본: `C:\Users\USER\Desktop\PSST\ART\public\`
- 1단계에서 저장소로 복사한다:
  - `ART\public\assets\` → `public/assets/`
  - `ART\public\data\sprites.json`, `ART\public\data\assets.json` → `public/data/`
- 이미지 경로는 코드에 하드코딩하지 말고 `sprites.json`, `assets.json`에서 읽는다.
- 이미지를 새로 만들거나 수정하지 않는다. 부족한 그림이 있으면 CSS로 대신하고 사용자에게 알린다.
- 에셋 사용 규칙은 `DESIGN.md` 6장(레이어, 스프라이트 상태, 에셋 목록, UI 디자인)을 따른다.

## 코드 규칙
- 프레임워크 없이 순수 HTML/CSS/JS(ES 모듈). 빌드 도구 없이 `public/`을 그대로 배포한다.
- 게임 규칙 코드(`public/js/core/`)는 브라우저와 Workers(Durable Object)가 **같은 파일**을 쓴다. DOM이나 브라우저 전용 API를 `core/`에 넣지 않는다.
- 술·카드·상대·규칙·상점 데이터는 `public/data/*.json`에 두고 코드에서 읽는다.
- 무작위는 경쟁 모드에서는 서버에서만 뽑는다. 클라이언트에 상대 손패·잔 내용 같은 숨겨진 정보를 보내지 않는다.
- 대사는 `DESIGN.md` 3.6의 문장을 그대로 쓴다. 림버스 원작 대사를 넣지 않는다.
- 사용자에게 보이는 글자는 모두 한국어.
- 파일을 고칠 때는 수정된 파일 전체가 정상 동작하는지 확인한다.

## 확인 방법
- 로컬 실행: `npx wrangler dev` (Workers + 정적 파일), D1은 `--local`
- 브라우저에서 직접 플레이해 보고, 콘솔 오류가 없는지 확인한다.
- 규칙 함수(`core/`)는 Node로 간단한 테스트 스크립트를 돌려 판정·카드 효과를 검증한다.

## 하지 말 것
- `git push`, 강제 푸시, 브랜치 삭제
- 광고·결제·유료 요소 추가 (비수익 팬게임)
- 원작 「PUKEY GODDESS SHOT TRICK」의 캐릭터·술·카드 이름이나 그림 사용
- `ART` 폴더의 파일 수정·삭제 (복사만)
