"use client";

import type { RoomInfo } from "@/game/protocol";

const SECRET_KEY = "lr:secret";
const NAME_KEY = "lr:name";

// Some browsers refuse storage (private modes, strict privacy settings, a full
// quota), and a few throw just for touching it. Fall back to memory, so the
// game still works for this visit.
const memory = new Map<string, string>();

export function storageGet(key: string): string | null {
  try {
    const value = localStorage.getItem(key);
    if (value !== null) return value;
  } catch {
    // fall through to memory
  }
  return memory.get(key) ?? null;
}

export function storageSet(key: string, value: string) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // memory only
  }
}

/** Private per-browser secret. The server derives your public player id from it. */
export function getSecret(): string {
  let secret = storageGet(SECRET_KEY);
  if (!secret) {
    secret = crypto.randomUUID();
    storageSet(SECRET_KEY, secret);
  }
  return secret;
}

export function getSavedName(): string {
  return typeof window === "undefined" ? "" : (storageGet(NAME_KEY) ?? "");
}

export function saveName(name: string) {
  storageSet(NAME_KEY, name.trim());
}

const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I or O: they read like 1 and 0

export const CODE_LENGTH = 3;
// Three random letters can spell something you'd rather not read out to a room.
const AVOID = new Set(["ASS", "CUM", "DIE", "DIK", "FAG", "FCK", "FUK", "FUX", "KKK", "KYS", "NAZ", "NGR", "SEX", "SXY", "TIT", "WTF", "XXX"]);

export function newRoomCode(): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
    const code = Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join("");
    if (!AVOID.has(code)) return code;
  }
}

export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z]/g, "").slice(0, CODE_LENGTH);
}

/** Parses a code from the room URL: ignores case and spaces without hiding extra letters or symbols. */
export function codeFromPath(segment: string): string {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // keep raw segment so validation rejects it
  }
  return decoded.toUpperCase().replace(/\s+/g, "");
}

export const isValidCode = (code: string) => code.length === CODE_LENGTH && /^[A-Z]+$/.test(code);

/** Where the game server (Cloudflare Worker) runs. Set NEXT_PUBLIC_PARTYKIT_HOST in production. */
export const PARTYKIT_HOST = process.env.NEXT_PUBLIC_PARTYKIT_HOST || "localhost:1999";

export function roomHttpUrl(code: string): string {
  const local = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|$)/.test(PARTYKIT_HOST);
  return `${local ? "http" : "https"}://${PARTYKIT_HOST}/parties/main/${code}`;
}

/** Asks the game server whether a room is in use. */
export async function fetchRoom(code: string): Promise<RoomInfo> {
  const res = await fetch(roomHttpUrl(code));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
