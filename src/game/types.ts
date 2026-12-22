export type Level = "easy" | "mixed" | "tricky";

export interface Settings {
  /** Seconds per turn on a fresh sheet. */
  turnTimer: number;
  /** Rounds you need to win the game. */
  winsNeeded: number;
  /** Include Q, X, Y and Z. */
  allLetters: boolean;
  level: Level;
  /** The host's own categories, one per line. */
  customText: string;
  /** Play only the host's categories. */
  customOnly: boolean;
}

export interface Player {
  id: string;
  name: string;
  score: number;
  isConnected: boolean;
}

/** One letter torn off the current sheet. */
export interface Rip {
  letter: string;
  playerId: string;
}

export interface Challenge {
  byId: string;
  againstId: string;
  letter: string;
  /** true = the answer counts, false = it doesn't. */
  votes: Record<string, boolean>;
}

/**
 * intro: everyone reads the category. turn: someone is on the clock.
 * challenge: clock stopped, everyone votes. result: the round has a winner.
 */
export type RoundPhase = "intro" | "turn" | "challenge" | "result";

export interface Round {
  category: string;
  phase: RoundPhase;
  phaseEndsAt: number;
  /** Everyone dealt into this round, in turn order. */
  order: string[];
  alive: string[];
  turnId: string;
  rips: Rip[];
  /** 1 for the first sheet. Each later sheet has a shorter timer. */
  sheet: number;
  /** The answer that can still be challenged. */
  lastRip: Rip | null;
  challenge: Challenge | null;
  /** Players whose challenge failed; they can't challenge again this round. */
  challengeSpent: string[];
  /** What just happened, for the strip under the flyer. */
  notice: string | null;
  winnerId: string | null;
}

export interface GameState {
  roomCode: string;
  phase: "lobby" | "playing" | "gameover";
  hostId: string;
  players: Player[];
  settings: Settings;
  roundNumber: number;
  round: Round | null;
  usedCategories: string[];
  rngState: number;
}

/** What a client may ask for. The server adds who is asking and when. */
export type ClientAction =
  | { type: "LEAVE" }
  | { type: "UPDATE_SETTINGS"; settings: Partial<Settings> }
  | { type: "REMOVE_PLAYER"; targetId: string }
  | { type: "START_GAME" }
  | { type: "SWAP_CATEGORY" }
  | { type: "RIP"; letter: string }
  | { type: "CHALLENGE"; letter: string }
  | { type: "VOTE"; ok: boolean }
  | { type: "NEXT_ROUND" }
  | { type: "REMATCH" };

export type GameAction =
  | (ClientAction & { playerId: string })
  | { type: "JOIN"; playerId: string; name: string }
  | { type: "SET_CONNECTED"; playerId: string; isConnected: boolean }
  | { type: "TICK" };

export type ActionResult = { ok: true; state: GameState } | { ok: false; error: string };

export const MAX_NAME_LENGTH = 20;
export const MAX_CUSTOM_LENGTH = 3000;
