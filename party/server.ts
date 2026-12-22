import { routePartykitRequest, Server, type Connection, type ConnectionContext, type WSMessage } from "partyserver";
import { applyAction, createGame, deadline } from "../src/game/engine";
import {
  CLIENT_ACTION_TYPES,
  MAX_MESSAGE_BYTES,
  playerIdFromSecret,
  viewFor,
  type ClientMessage,
  type RoomInfo,
  type ServerMessage,
} from "../src/game/protocol";
import type { GameAction, GameState } from "../src/game/types";

interface ConnState {
  playerId: string;
}

/** How long a dropped connection keeps its seat before the player counts as away. */
const RECONNECT_GRACE_MS = 8_000;
const STORAGE_KEY = "game";
/** A room nobody has been in for this long is cleared, so its code can be used again. */
const IDLE_RESET_MS = 2 * 60 * 60 * 1000;

/**
 * One instance per room code. It owns the authoritative GameState, runs the
 * pure reducer in src/game/engine.ts, and sends every connection only the
 * view that player is allowed to see. It runs as a Cloudflare Durable Object;
 * clients reach it at /parties/main/:code (the "Main" binding, kebab-cased).
 */
export class Main extends Server<Env> {
  private game!: GameState;
  private phaseTimer: ReturnType<typeof setTimeout> | null = null;
  private awayTimers = new Map<string, ReturnType<typeof setTimeout>>();

  async onStart() {
    const saved = await this.ctx.storage.get<GameState>(STORAGE_KEY);
    this.game = saved ?? createGame(this.name.toUpperCase(), randomSeed());
    // After a restart nobody is connected yet: anyone who doesn't come back within the grace period is away.
    for (const p of this.game.players) if (p.isConnected) this.markAwaySoon(p.id);
    if (saved && (await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + IDLE_RESET_MS);
    this.afterChange(false);
  }

  async onConnect(conn: Connection<ConnState>, ctx: ConnectionContext) {
    const secret = new URL(ctx.request.url).searchParams.get("secret") ?? "";
    if (secret.length < 16 || secret.length > 128) {
      conn.close(4000, "Missing player secret");
      return;
    }
    const playerId = await playerIdFromSecret(secret);
    conn.setState({ playerId });
    void this.ctx.storage.deleteAlarm();
    this.cancelAway(playerId);

    // Returning players get their seat back straight away.
    const existing = this.game.players.find((p) => p.id === playerId);
    if (existing && !existing.isConnected) {
      this.apply({ type: "JOIN", playerId, name: existing.name });
    }
    this.sendView(conn);
  }

  onMessage(sender: Connection<ConnState>, raw: WSMessage) {
    const playerId = sender.state?.playerId;
    if (!playerId || typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES) return;

    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    let action: GameAction | null = null;
    if (msg?.t === "join" && typeof msg.name === "string") {
      action = { type: "JOIN", playerId, name: msg.name };
    } else if (msg?.t === "action" && msg.action && (CLIENT_ACTION_TYPES as readonly string[]).includes(msg.action.type)) {
      // The server, not the client, decides who is acting.
      action = { ...msg.action, playerId };
    }
    if (!action) return;

    const error = this.apply(action);
    if (error) send(sender, { t: "error", message: error });
  }

  onClose(conn: Connection<ConnState>) {
    const playerId = conn.state?.playerId;
    if (playerId && !this.isOnline(playerId)) this.markAwaySoon(playerId);
    if (this.connectionCount() === 0) void this.ctx.storage.setAlarm(Date.now() + IDLE_RESET_MS);
  }

  /** Fires when the room has been empty for IDLE_RESET_MS: start afresh. */
  async onAlarm() {
    if (this.connectionCount() > 0) return;
    await this.ctx.storage.delete(STORAGE_KEY);
    this.game = createGame(this.name.toUpperCase(), randomSeed());
    for (const t of this.awayTimers.values()) clearTimeout(t);
    this.awayTimers.clear();
    this.schedulePhaseEnd();
  }

  /** GET /parties/main/:room — lets the join form check a code exists. */
  async onRequest(req: Request) {
    if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
    const info: RoomInfo = {
      exists: this.game.players.length > 0,
      phase: this.game.players.length ? this.game.phase : null,
      playerCount: this.game.players.filter((p) => p.isConnected).length,
    };
    return Response.json(info, { headers: { "Access-Control-Allow-Origin": "*" } });
  }

  // -------------------------------------------------------------------------

  /** Applies an action; returns an error message if it was rejected. */
  private apply(action: GameAction): string | null {
    const result = applyAction(this.game, action, Date.now());
    if (!result.ok) return result.error;
    if (result.state !== this.game) {
      this.game = result.state;
      this.afterChange(true);
    }
    return null;
  }

  private afterChange(persist: boolean) {
    if (persist) void this.ctx.storage.put(STORAGE_KEY, this.game);
    for (const conn of this.getConnections<ConnState>()) this.sendView(conn);
    this.schedulePhaseEnd();
  }

  private sendView(conn: Connection<ConnState>) {
    const playerId = conn.state?.playerId;
    if (!playerId) return;
    send(conn, { t: "view", view: viewFor(this.game, playerId), serverNow: Date.now() });
  }

  private schedulePhaseEnd() {
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    this.phaseTimer = null;
    if (this.game.phase !== "playing" || !this.game.round) return;
    const endsAt = deadline(this.game.round);
    this.phaseTimer = setTimeout(() => this.apply({ type: "TICK" }), Math.max(0, endsAt - Date.now()) + 50);
  }

  private connectionCount() {
    let n = 0;
    for (const _ of this.getConnections()) n++;
    return n;
  }

  private isOnline(playerId: string) {
    for (const c of this.getConnections<ConnState>()) if (c.state?.playerId === playerId) return true;
    return false;
  }

  private markAwaySoon(playerId: string) {
    this.cancelAway(playerId);
    this.awayTimers.set(
      playerId,
      setTimeout(() => {
        this.awayTimers.delete(playerId);
        if (!this.isOnline(playerId)) this.apply({ type: "SET_CONNECTED", playerId, isConnected: false });
      }, RECONNECT_GRACE_MS),
    );
  }

  private cancelAway(playerId: string) {
    const t = this.awayTimers.get(playerId);
    if (t) clearTimeout(t);
    this.awayTimers.delete(playerId);
  }
}

function send(conn: Connection<ConnState>, msg: ServerMessage) {
  conn.send(JSON.stringify(msg));
}

function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0] | 0;
}

/** Worker entry: hands /parties/main/:code to that room's Durable Object. */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET" } });
    }
    return (await routePartykitRequest(request, env)) ?? new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
