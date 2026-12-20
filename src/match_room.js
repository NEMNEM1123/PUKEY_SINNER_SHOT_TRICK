// 대결 방 (Durable Object, 매치마다 1개). 진짜 상태는 여기에만 있고, 각자에게 자기 시점만 보낸다.
import { createMatch, act, timeout, forfeit, actor, viewFor } from '../public/js/core/match.js';
import { botMessage } from '../public/js/story/bot.js';
import { recordMatch } from './rank.js';
import drinks from '../public/data/drinks.json';
import cards from '../public/data/cards.json';
import ranked from '../public/data/cards_ranked.json';

const DATA = { drinks, cards: { ...cards, ...ranked } };
const JOIN_MS = 20_000;
const RECONNECT_MS = 60_000;
const BOT_DELAY = 900;

export class MatchRoom {
  constructor(ctx, env) {
    this.env = env;
    this.players = null;
    this.sockets = [null, null];
    this.gone = [null, null]; // 재접속 대기 타이머
    this.match = null;
    this.timer = null;
    this.botTimer = null;
    this.recorded = false;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/init') return this.init(await request.json());

    const user = JSON.parse(decodeURIComponent(request.headers.get('x-user')));
    const i = this.players?.findIndex((p) => p.id === user.id) ?? -1;
    if (i < 0 || this.aborted) return new Response('없는 방', { status: 404 });

    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    this.sockets[i]?.close(4000, '다른 곳에서 접속');
    this.sockets[i] = server;
    clearTimeout(this.gone[i]);
    this.gone[i] = null;

    server.addEventListener('message', (event) => this.onMessage(i, server, event.data));
    const closed = () => this.onClose(i, server);
    server.addEventListener('close', closed);
    server.addEventListener('error', closed);

    if (this.match) {
      this.send(i);
      if (this.match.over) server.close(1000, 'over');
      else this.sendTo(1 - i, { type: 'opponent_connection', connected: true });
    } else if (this.players.every((p, k) => p.bot || this.sockets[k])) {
      this.start();
    }
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': 'psst' } });
  }

  init({ matchId, practice, players }) {
    if (this.players) return new Response('이미 있음', { status: 409 });
    this.matchId = matchId;
    this.practice = practice;
    this.players = practice ? [players[0], { id: 'bot', nickname: 'AI 연습 상대', avatar: 'dante', bot: true }] : players;
    this.joinTimer = setTimeout(() => this.abort(), JOIN_MS);
    return new Response('ok');
  }

  /** 상대가 끝내 들어오지 않으면 기록 없이 닫는다. */
  abort() {
    if (this.match) return;
    this.aborted = true;
    this.sockets.forEach((s, i) => {
      this.sendTo(i, { type: 'aborted', message: '상대가 들어오지 않았습니다.' });
      s?.close(1000, 'aborted');
    });
  }

  start() {
    clearTimeout(this.joinTimer);
    this.match = createMatch(DATA);
    this.afterChange();
  }

  sendTo(i, message) {
    try { this.sockets[i]?.send(JSON.stringify(message)); } catch { /* 끊긴 연결 */ }
  }

  send(i) {
    const foe = this.players[1 - i];
    this.sendTo(i, {
      ...viewFor(this.match, i),
      practice: this.practice,
      names: { you: this.players[i].nickname, opp: foe.nickname },
      avatars: { you: this.players[i].avatar, opp: foe.avatar },
      rank: this.rankResult?.[i] ?? null,
    });
  }

  /** 상태가 바뀔 때마다: 전송, 제한 시간, 봇, 종료 처리. */
  afterChange() {
    clearTimeout(this.timer);
    clearTimeout(this.botTimer);
    if (this.match.over) {
      this.finish().catch((e) => console.error(e));
      return;
    }
    [0, 1].forEach((i) => this.send(i));
    this.timer = setTimeout(() => {
      timeout(this.match);
      this.afterChange();
    }, Math.max(0, this.match.deadline - Date.now()));
    if (this.practice && actor(this.match) === 1) {
      this.botTimer = setTimeout(() => {
        try {
          act(this.match, 1, botMessage(this.match, 1));
        } catch (e) {
          console.error(e);
          timeout(this.match);
        }
        this.afterChange();
      }, BOT_DELAY);
    }
  }

  onMessage(i, socket, raw) {
    if (socket !== this.sockets[i] || !this.match || this.match.over) return;
    try {
      if (raw.length > 2000) throw new Error('잘못된 요청입니다');
      act(this.match, i, JSON.parse(raw));
    } catch (e) {
      this.sendTo(i, { type: 'error', message: e instanceof SyntaxError ? '잘못된 요청입니다' : e.message });
      return;
    }
    this.afterChange();
  }

  onClose(i, socket) {
    if (socket !== this.sockets[i]) return;
    this.sockets[i] = null;
    if (!this.match || this.match.over) return;
    this.sendTo(1 - i, { type: 'opponent_connection', connected: false, waitMs: RECONNECT_MS });
    this.gone[i] = setTimeout(() => {
      forfeit(this.match, i, 'disconnect');
      this.afterChange();
    }, RECONNECT_MS);
  }

  async finish() {
    if (this.recorded) return;
    this.recorded = true;
    this.gone.forEach(clearTimeout);
    if (!this.practice) {
      try {
        this.rankResult = await recordMatch(this.env, this.matchId, this.players, this.match);
      } catch (e) {
        console.error('매치 기록 실패', e);
      }
    }
    [0, 1].forEach((i) => {
      this.send(i);
      this.sockets[i]?.close(1000, 'over');
    });
  }
}
