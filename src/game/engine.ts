import { categoryPool } from "./categories";
import { nextRandom } from "./rng";
import {
  MAX_CUSTOM_LENGTH,
  MAX_NAME_LENGTH,
  type ActionResult,
  type GameAction,
  type GameState,
  type Player,
  type Round,
  type Settings,
} from "./types";

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const INTRO_MS = 5000;
export const VOTE_MS = 15_000;
export const RESULT_MS = 10_000;
/** A tap made in time can reach the server late; it still counts within this long. */
export const TAP_GRACE_MS = 400;
/** Each new sheet runs at this fraction of the previous sheet's timer. */
const SHEET_SPEEDUP = 0.75;
const MIN_TURN_MS = 3000;

const HARD_LETTERS = "QXYZ";
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

export const DEFAULT_SETTINGS: Settings = {
  turnTimer: 10,
  winsNeeded: 3,
  allLetters: false,
  level: "easy",
  customText: "",
  customOnly: false,
};

export const lettersFor = (s: Pick<Settings, "allLetters">) =>
  s.allLetters ? ALPHABET : ALPHABET.filter((l) => !HARD_LETTERS.includes(l));

export const turnMs = (s: Pick<Settings, "turnTimer">, sheet: number) =>
  Math.max(MIN_TURN_MS, Math.round(s.turnTimer * 1000 * SHEET_SPEEDUP ** (sheet - 1)));

export function createGame(roomCode: string, seed: number): GameState {
  return {
    roomCode,
    phase: "lobby",
    hostId: "",
    players: [],
    settings: DEFAULT_SETTINGS,
    roundNumber: 0,
    round: null,
    usedCategories: [],
    rngState: seed | 0,
  };
}

/** Pure reducer: never mutates `state`. Rejects illegal actions with a readable error. */
export function applyAction(state: GameState, action: GameAction, now: number): ActionResult {
  switch (action.type) {
    case "JOIN":
      return join(state, action.playerId, action.name);
    case "LEAVE":
      if (!find(state, action.playerId)) return ok(state);
      return state.phase === "playing" ? setConnected(state, action.playerId, false, now) : ok(drop(state, action.playerId));
    case "SET_CONNECTED":
      return setConnected(state, action.playerId, action.isConnected, now);
    case "TICK":
      return ok(tick(state, now));
    case "RIP":
      return rip(state, action.playerId, action.letter, now);
    case "CHALLENGE":
      return challenge(state, action.playerId, action.letter, now);
    case "VOTE":
      return vote(state, action.playerId, action.ok, now);
  }

  // Everything below is the host's call.
  if (action.playerId !== state.hostId) return fail("Only the host can do that.");
  switch (action.type) {
    case "UPDATE_SETTINGS":
      if (state.phase !== "lobby") return fail("Settings can only be changed in the lobby.");
      return ok({ ...state, settings: cleanSettings({ ...state.settings, ...action.settings }) });
    case "REMOVE_PLAYER":
      if (state.phase !== "lobby") return fail("Players can only be removed in the lobby.");
      if (action.targetId === state.hostId) return fail("You can't remove yourself.");
      if (!find(state, action.targetId)) return fail("They've already left.");
      return ok(drop(state, action.targetId));
    case "START_GAME":
      if (state.phase !== "lobby") return fail("The game has already started.");
      if (present(state).length < MIN_PLAYERS) return fail(`You need at least ${MIN_PLAYERS} players.`);
      return ok(beginRound({ ...resetScores(state), phase: "playing" }, now));
    case "SWAP_CATEGORY": {
      if (state.phase !== "playing" || state.round?.phase !== "intro") return fail("Too late to swap, the round is on.");
      const [category, next] = drawCategory(state);
      return ok(withRound(next, { ...state.round, category, phaseEndsAt: now + INTRO_MS }));
    }
    case "NEXT_ROUND":
      if (state.phase !== "playing" || state.round?.phase !== "result") return fail("This round isn't over yet.");
      return ok(afterResult(state, now));
    case "REMATCH":
      if (state.phase !== "gameover") return fail("The game isn't over yet.");
      return ok(backToLobby(state));
  }
}

// --- Room ------------------------------------------------------------------

function join(state: GameState, playerId: string, rawName: string): ActionResult {
  const name = rawName.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH).trim();
  if (!name) return fail("Pick a name first.");
  const existing = find(state, playerId);
  if (!existing && state.players.length >= MAX_PLAYERS) return fail("The room is full.");
  const player: Player = {
    id: playerId,
    score: existing?.score ?? 0,
    name: uniqueName(state, name, playerId),
    isConnected: true,
  };
  const players = existing ? state.players.map((p) => (p.id === playerId ? player : p)) : [...state.players, player];
  const next = { ...state, players };
  return ok(find(next, next.hostId)?.isConnected ? next : { ...next, hostId: playerId });
}

function setConnected(state: GameState, playerId: string, isConnected: boolean, now: number): ActionResult {
  const player = find(state, playerId);
  if (!player || player.isConnected === isConnected) return ok(state);
  let next: GameState = { ...state, players: state.players.map((p) => (p.id === playerId ? { ...p, isConnected } : p)) };
  if (isConnected) return ok(find(next, next.hostId)?.isConnected ? next : { ...next, hostId: playerId });
  if (playerId === next.hostId) next = handOffHost(next);
  const round = next.round;
  if (next.phase !== "playing" || !round || round.phase === "result") return ok(next);
  if (round.phase === "challenge") {
    // If the accused walked out there's nothing left to argue about.
    if (round.challenge!.againstId === playerId) return ok(settle(next, false, now));
    if (round.alive.includes(playerId)) next = eliminate(next, playerId, `${player.name} left.`, now, true);
    return ok(next.round!.phase === "challenge" ? settleIfDone(next, now) : next);
  }
  return ok(round.alive.includes(playerId) ? eliminate(next, playerId, `${player.name} left.`, now) : next);
}

function drop(state: GameState, playerId: string): GameState {
  const next = { ...state, players: state.players.filter((p) => p.id !== playerId) };
  return playerId === state.hostId ? handOffHost(next) : next;
}

/** With nobody connected the role stays put until the next person joins. */
function handOffHost(state: GameState): GameState {
  const heir = state.players.find((p) => p.isConnected);
  return heir ? { ...state, hostId: heir.id } : state;
}

function uniqueName(state: GameState, name: string, selfId: string): string {
  const taken = new Set(state.players.filter((p) => p.id !== selfId).map((p) => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  let n = 2;
  while (taken.has(`${name} ${n}`.toLowerCase())) n++;
  return `${name} ${n}`;
}

function cleanSettings(s: Settings): Settings {
  const int = (v: unknown, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v)) || min));
  return {
    turnTimer: int(s.turnTimer, 5, 60),
    winsNeeded: int(s.winsNeeded, 1, 10),
    allLetters: !!s.allLetters,
    level: (["easy", "mixed", "tricky"] as const).includes(s.level) ? s.level : "easy",
    customText: typeof s.customText === "string" ? s.customText.slice(0, MAX_CUSTOM_LENGTH) : "",
    customOnly: !!s.customOnly,
  };
}

// --- Rounds ----------------------------------------------------------------

function drawCategory(state: GameState): [string, GameState] {
  const pool = categoryPool(state.settings);
  let used = state.usedCategories;
  let options = pool.filter((c) => !used.includes(c));
  if (!options.length) {
    // Every category has come up: start over, just not with the one on screen.
    used = [];
    options = pool.filter((c) => c !== state.round?.category);
    if (!options.length) options = pool;
  }
  const [r, rngState] = nextRandom(state.rngState);
  const category = options[Math.floor(r * options.length)];
  return [category, { ...state, usedCategories: [...used, category], rngState }];
}

function beginRound(state: GameState, now: number): GameState {
  const seats = present(state).map((p) => p.id);
  // The opening seat moves round by one each time.
  const start = state.roundNumber % seats.length;
  const order = [...seats.slice(start), ...seats.slice(0, start)];
  const [category, next] = drawCategory(state);
  return {
    ...next,
    roundNumber: state.roundNumber + 1,
    round: {
      category,
      phase: "intro",
      phaseEndsAt: now + INTRO_MS,
      order,
      alive: order,
      turnId: order[0],
      rips: [],
      sheet: 1,
      lastRip: null,
      challenge: null,
      challengeSpent: [],
      notice: null,
      winnerId: null,
    },
  };
}

function rip(state: GameState, playerId: string, letter: string, now: number): ActionResult {
  const round = state.round;
  if (state.phase !== "playing" || !round || round.phase !== "turn") return fail("Hold on, nobody's on the clock.");
  if (round.turnId !== playerId) return fail("It's not your turn.");
  if (now > round.phaseEndsAt + TAP_GRACE_MS) return fail("Time's up!");
  if (!lettersFor(state.settings).includes(letter)) return fail("That letter isn't on the sheet.");
  if (round.rips.some((r) => r.letter === letter)) return fail(`${letter} is already gone.`);
  const move = { letter, playerId };
  let next: Round = { ...round, rips: [...round.rips, move], lastRip: move, notice: null };
  if (next.rips.length === lettersFor(state.settings).length) {
    next = { ...next, rips: [], sheet: round.sheet + 1, notice: "Every letter's gone. Fresh sheet, faster clock!" };
  }
  return ok(startTurn(withRound(state, next), after(round, playerId), now));
}

function startTurn(state: GameState, turnId: string, now: number): GameState {
  const round = state.round!;
  return withRound(state, {
    ...round,
    phase: "turn",
    turnId,
    challenge: null,
    phaseEndsAt: now + turnMs(state.settings, round.sheet),
  });
}

/** The next player still in, going round the table from `playerId`. */
function after(round: Round, playerId: string): string {
  const i = round.order.indexOf(playerId);
  for (let step = 1; step <= round.order.length; step++) {
    const id = round.order[(i + step) % round.order.length];
    if (round.alive.includes(id) && id !== playerId) return id;
  }
  return playerId;
}

/** Knocks someone out, then ends the round or moves on. `hold` leaves a running vote alone. */
function eliminate(state: GameState, playerId: string, notice: string, now: number, hold = false): GameState {
  const round = state.round!;
  const nextUp = round.turnId === playerId ? after(round, playerId) : round.turnId;
  const alive = round.alive.filter((id) => id !== playerId);
  const next = withRound(state, { ...round, alive, turnId: nextUp, notice, lastRip: hold ? round.lastRip : null });
  if (alive.length === 1) return finish(next, alive[0], now);
  if (hold || round.phase === "intro" || nextUp === round.turnId) return next;
  return startTurn(next, nextUp, now);
}

function finish(state: GameState, winnerId: string, now: number): GameState {
  return withRound(
    { ...state, players: state.players.map((p) => (p.id === winnerId ? { ...p, score: p.score + 1 } : p)) },
    { ...state.round!, phase: "result", phaseEndsAt: now + RESULT_MS, challenge: null, lastRip: null, winnerId },
  );
}

function tick(state: GameState, now: number): GameState {
  const round = state.round;
  if (state.phase !== "playing" || !round || now < deadline(round)) return state;
  switch (round.phase) {
    case "intro":
      return startTurn(state, round.turnId, now);
    case "turn":
      return eliminate(state, round.turnId, `${find(state, round.turnId)?.name} ran out of time.`, now);
    case "challenge":
      return settle(state, verdict(round), now);
    case "result":
      return afterResult(state, now);
  }
}

/** When the server should next call TICK. */
export function deadline(round: Round): number {
  return round.phaseEndsAt + (round.phase === "turn" ? TAP_GRACE_MS : 0);
}

function afterResult(state: GameState, now: number): GameState {
  if (state.players.some((p) => p.score >= state.settings.winsNeeded)) return { ...state, phase: "gameover" };
  if (present(state).length < MIN_PLAYERS) return backToLobby(state);
  return beginRound(state, now);
}

function backToLobby(state: GameState): GameState {
  return { ...resetScores(state), players: resetScores(state).players.filter((p) => p.isConnected), phase: "lobby", round: null };
}

function resetScores(state: GameState): GameState {
  return { ...state, roundNumber: 0, players: state.players.map((p) => ({ ...p, score: 0 })) };
}

// --- Challenges --------------------------------------------------------------

function challenge(state: GameState, playerId: string, letter: string, now: number): ActionResult {
  const round = state.round;
  if (!find(state, playerId)) return fail("Only players can challenge.");
  // The letter says which answer they meant, in case another landed first.
  if (state.phase !== "playing" || round?.phase !== "turn" || round.lastRip?.letter !== letter) return fail("Too late to challenge that one.");
  if (round.lastRip.playerId === playerId) return fail("You can't challenge yourself.");
  if (round.challengeSpent.includes(playerId)) return fail("Your last challenge failed, so you're out of them this round.");
  return ok(
    withRound(state, {
      ...round,
      phase: "challenge",
      phaseEndsAt: now + VOTE_MS,
      notice: null,
      challenge: { byId: playerId, againstId: round.lastRip.playerId, letter, votes: { [playerId]: false } },
    }),
  );
}

function vote(state: GameState, playerId: string, counts: boolean, now: number): ActionResult {
  const round = state.round;
  if (round?.phase !== "challenge" || !round.challenge) return fail("There's no vote going on.");
  if (!find(state, playerId)) return fail("Only players can vote.");
  if (playerId === round.challenge.byId) return fail("You made the challenge, so your vote is in.");
  const votes = { ...round.challenge.votes, [playerId]: !!counts };
  return ok(settleIfDone(withRound(state, { ...round, challenge: { ...round.challenge, votes } }), now));
}

function settleIfDone(state: GameState, now: number): GameState {
  const { votes, againstId } = state.round!.challenge!;
  // Conceding ends it on the spot.
  if (votes[againstId] === false) return settle(state, false, now);
  return present(state).every((p) => p.id in votes) ? settle(state, verdict(state.round!), now) : state;
}

/** Ties go to the answer. The accused backs their own answer unless they concede. */
function verdict(round: Round): boolean {
  const votes = Object.values({ [round.challenge!.againstId]: true, ...round.challenge!.votes });
  const against = votes.filter((v) => !v).length;
  return against <= votes.length - against;
}

function settle(state: GameState, counts: boolean, now: number): GameState {
  const round = state.round!;
  const { byId, againstId, letter } = round.challenge!;
  if (counts) {
    const cleared = withRound(state, {
      ...round,
      lastRip: null,
      challengeSpent: [...round.challengeSpent, byId],
      notice: `The answer stands. No more challenges this round for ${find(state, byId)?.name}.`,
    });
    return startTurn(cleared, round.turnId, now);
  }
  // A bad answer never used its letter, so the tab goes back on (unless that sheet is finished).
  const restored: Round = { ...round, phase: "turn", challenge: null, rips: round.rips.filter((r) => r.letter !== letter) };
  const next = eliminate(withRound(state, restored), againstId, `Voted down. ${find(state, againstId)?.name} is out.`, now);
  return next.round!.phase === "result" ? next : startTurn(next, next.round!.turnId, now);
}

// --- Helpers -----------------------------------------------------------------

const ok = (state: GameState): ActionResult => ({ ok: true, state });
const fail = (error: string): ActionResult => ({ ok: false, error });
const find = (state: GameState, id: string) => state.players.find((p) => p.id === id);
const present = (state: GameState) => state.players.filter((p) => p.isConnected);
const withRound = (state: GameState, round: Round): GameState => ({ ...state, round });
