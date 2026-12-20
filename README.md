# PUKEY SINNER SHOT TRICK (PSST)

림버스 컴퍼니 **비공식 팬게임**입니다. 비수익이며 광고·결제·유료 요소가 없습니다.
림버스 컴퍼니의 캐릭터와 세계관 저작권은 Project Moon에 있습니다.
캐릭터·배경 이미지는 AI로 생성했습니다.

기획은 [DESIGN.md](DESIGN.md)를 참고하세요.

## 로컬 실행

```
npm install
npm run db:local   # 로컬 D1 테이블 만들기
npm run dev
npm test
```

## 관리자 모드

`/admin.html` 에서 어드민 키(16자 이상)를 넣으면 열립니다. 키가 설정돼 있지 않으면 열리지 않습니다.
키는 저장소에 넣지 않습니다.

- 로컬: `.dev.vars` 파일에 `ADMIN_KEY=키` (git 에서 제외됨)
- 배포: `npx wrangler secret put ADMIN_KEY`

## 배포

**처음 한 번**은 D1 데이터베이스를 만들어야 합니다. 하지 않으면 배포가 실패합니다.

```
npx wrangler login
npx wrangler d1 create psst            # 출력된 database_id 를 wrangler.toml 에 넣고 커밋
npx wrangler d1 migrations apply psst --remote
```

그다음 Cloudflare Workers에 저장소를 연결하면 `main` 푸시 때 자동 배포됩니다 (배포 명령: `npx wrangler deploy`).
