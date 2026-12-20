// 매칭 대기열 (Durable Object, 전역 1개). DESIGN 4.5 매칭 규칙.
import { currentElo } from './rank.js';

const PRACTICE_AFTER = 60_000;

export class Matchmaker {
  constructor(ctx, env) {
    this.env = env;
    this.queue = new Map(); // userId → { socket, user, elo, since, offered }
    this.timer = null;
  }

  async fetch(request) {
    const user = JSON.parse(decodeURIComponent(request.headers.get('x-user')));
    const elo = await currentElo(this.env, user.id);
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    this.queue.get(user.id)?.socket.close(4000, '다른 곳에서 접속');
    const entry = { socket: server, user, elo, since: Date.now(), offered: false };
    this.queue.set(user.id, entry);

    const leave = () => {
      if (this.queue.get(user.id) === entry) this.queue.delete(user.id);
    };
    server.addEventListener('close', leave);
    server.addEventListener('error', leave);
    server.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'practice' && entry.offered && this.queue.get(user.id) === entry) {
        leave();
        this.createRoom([entry], true).catch((e) => console.error(e));
      }
    });

    this.timer ??= setInterval(() => this.tick(), 1000);
    this.tick();
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': 'psst' } });
  }

  /** 실력치 차이 ±100 에서 10초마다 ±50, 최대 ±400. */
  tick() {
    const range = (e) => Math.min(400, 100 + 50 * Math.floor((Date.now() - e.since) / 10_000));
    const waiting = [...this.queue.values()].sort((a, b) => a.since - b.since);
    for (const a of waiting) {
      if (!this.queue.has(a.user.id)) continue;
      const b = waiting.find((o) => o !== a && this.queue.has(o.user.id)
        && Math.abs(o.elo - a.elo) <= Math.max(range(a), range(o)));
      if (b) {
        this.queue.delete(a.user.id);
        this.queue.delete(b.user.id);
        this.createRoom([a, b], false).catch((e) => console.error(e));
      } else if (!a.offered && Date.now() - a.since >= PRACTICE_AFTER) {
        a.offered = true;
        a.socket.send(JSON.stringify({ type: 'offer_practice' }));
      }
    }
    if (!this.queue.size) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async createRoom(entries, practice) {
    const matchId = crypto.randomUUID();
    const room = this.env.MATCH_ROOM.get(this.env.MATCH_ROOM.idFromName(matchId));
    const res = await room.fetch('https://room/init', {
      method: 'POST',
      body: JSON.stringify({ matchId, practice, players: entries.map((e) => e.user) }),
    });
    for (const e of entries) {
      try {
        e.socket.send(JSON.stringify(res.ok ? { type: 'matched', matchId } : { type: 'error', message: '방을 만들지 못했습니다.' }));
        e.socket.close(1000, 'matched');
      } catch { /* 이미 끊긴 연결 */ }
    }
  }
}
