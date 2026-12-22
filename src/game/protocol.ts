import { parseCustom } from "./categories";
import type { ClientAction, GameState, Settings } from "./types";

export const CLIENT_ACTION_TYPES = [
  "LEAVE",
  "UPDATE_SETTINGS",
  "REMOVE_PLAYER",
  "START_GAME",
  "SWAP_CATEGORY",
  "RIP",
  "CHALLENGE",
  "VOTE",
  "NEXT_ROUND",
  "REMATCH",
] as const satisfies readonly ClientAction["type"][];

export type ClientMessage =
  /** Take a seat (or update your name). Without one you're a spectator. */
  | { t: "join"; name: string }
  | { t: "action"; action: ClientAction };

/** What one person sees. Only the host gets the text of the house categories. */
export interface PlayerView extends Omit<GameState, "rngState" | "usedCategories" | "settings"> {
  settings: Settings;
  customCount: number;
  viewerId: string;
  isHost: boolean;
  isSpectator: boolean;
}

export type ServerMessage = { t: "view"; view: PlayerView; serverNow: number } | { t: "error"; message: string };

/** Response of GET /parties/main/:room, used to check a code before joining. */
export interface RoomInfo {
  exists: boolean;
  phase: GameState["phase"] | null;
  playerCount: number;
}

export const MAX_MESSAGE_BYTES = 8192;

export function viewFor(state: GameState, viewerId: string): PlayerView {
  const { rngState: _r, usedCategories: _u, ...rest } = state;
  const isHost = viewerId === state.hostId;
  return {
    ...rest,
    settings: isHost ? state.settings : { ...state.settings, customText: "" },
    customCount: parseCustom(state.settings.customText).length,
    viewerId,
    isHost,
    isSpectator: !state.players.some((p) => p.id === viewerId),
  };
}

/** Public id derived from the browser's private secret. Others see the id, never the secret. */
export async function playerIdFromSecret(secret: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`lr:${secret}`));
  return Array.from(new Uint8Array(bytes).slice(0, 9), (b) => b.toString(16).padStart(2, "0")).join("");
}
