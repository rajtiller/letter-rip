import { describe, expect, it } from "vitest";
import { categoryPool, EASY, parseCustom, TRICKY } from "./categories";
import { applyAction, createGame, deadline, DEFAULT_SETTINGS, INTRO_MS, lettersFor, turnMs } from "./engine";
import { viewFor } from "./protocol";
import type { ClientAction, GameAction, GameState, Settings } from "./types";

/** Drives a game with a fake clock. */
class Table {
  now = 1_000_000;
  state: GameState;
  constructor(names: string[], settings: Partial<Settings> = {}) {
    this.state = createGame("ABC", 7);
    for (const n of names) this.act({ type: "JOIN", playerId: n, name: n });
    this.by(names[0], { type: "UPDATE_SETTINGS", settings });
  }
  try(action: GameAction): string | null {
    const r = applyAction(this.state, action, this.now);
    if (r.ok) this.state = r.state;
    return r.ok ? null : r.error;
  }
  act(action: GameAction) {
    expect(this.try(action)).toBeNull();
  }
  by(playerId: string, action: ClientAction) {
    this.act({ ...action, playerId });
  }
  /** Lets the current phase run out. */
  expire() {
    this.now = deadline(this.state.round!);
    this.act({ type: "TICK" });
  }
  start() {
    this.by(this.state.hostId, { type: "START_GAME" });
    this.expire();
  }
  rip(letter: string) {
    this.by(this.round.turnId, { type: "RIP", letter });
  }
  get round() {
    return this.state.round!;
  }
}

describe("turns", () => {
  it("passes the turn round the table and resets the clock", () => {
    const t = new Table(["a", "b", "c"]);
    t.start();
    expect(t.round.turnId).toBe("a");
    t.now += 4000;
    t.rip("S");
    expect(t.round.turnId).toBe("b");
    expect(t.round.phaseEndsAt).toBe(t.now + 10_000);
    t.rip("T");
    t.rip("P");
    expect(t.round.turnId).toBe("a");
  });

  it("rejects used letters, missing letters and other people's turns", () => {
    const t = new Table(["a", "b"]);
    t.start();
    expect(t.try({ type: "RIP", playerId: "b", letter: "S" })).toMatch(/not your turn/);
    expect(t.try({ type: "RIP", playerId: "a", letter: "Q" })).toMatch(/isn't on the sheet/);
    t.rip("S");
    expect(t.try({ type: "RIP", playerId: "b", letter: "S" })).toMatch(/already gone/);
  });

  it("allows a tap that arrives just late, but not later", () => {
    const t = new Table(["a", "b"]);
    t.start();
    t.now = t.round.phaseEndsAt + 300;
    t.rip("S");
    t.now = t.round.phaseEndsAt + 500;
    expect(t.try({ type: "RIP", playerId: "b", letter: "T" })).toMatch(/Time/);
  });

  it("knocks out whoever runs out of time; last one in wins the round", () => {
    const t = new Table(["a", "b", "c"]);
    t.start();
    t.expire();
    expect(t.round.alive).toEqual(["b", "c"]);
    expect(t.round.turnId).toBe("b");
    t.expire();
    expect(t.round.phase).toBe("result");
    expect(t.round.winnerId).toBe("c");
    expect(t.state.players.find((p) => p.id === "c")!.score).toBe(1);
  });

  it("starts a fresh, faster sheet when every letter is gone", () => {
    const t = new Table(["a", "b"]);
    t.start();
    for (const l of lettersFor(t.state.settings)) t.rip(l);
    expect(t.round.sheet).toBe(2);
    expect(t.round.rips).toEqual([]);
    expect(t.round.phaseEndsAt - t.now).toBe(7500);
    expect(turnMs(DEFAULT_SETTINGS, 20)).toBe(3000);
  });
});

describe("challenges", () => {
  const setup = (names = ["a", "b", "c", "d"]) => {
    const t = new Table(names);
    t.start();
    t.rip("S");
    return t;
  };

  it("stops the clock and knocks the player out on a majority, putting the letter back", () => {
    const t = setup();
    t.by("b", { type: "CHALLENGE", letter: "S" });
    expect(t.try({ type: "RIP", playerId: "b", letter: "T" })).not.toBeNull();
    t.by("c", { type: "VOTE", ok: false });
    t.by("d", { type: "VOTE", ok: false });
    expect(t.round.phase).toBe("challenge");
    t.by("a", { type: "VOTE", ok: true });
    expect(t.round.alive).toEqual(["b", "c", "d"]);
    expect(t.round.rips).toEqual([]);
    expect(t.round.phase).toBe("turn");
    expect(t.round.turnId).toBe("b");
  });

  it("lets the answer stand on a tie and spends the challenge", () => {
    const t = setup();
    t.by("b", { type: "CHALLENGE", letter: "S" });
    t.by("c", { type: "VOTE", ok: false });
    t.by("d", { type: "VOTE", ok: true });
    t.expire();
    expect(t.round.alive).toHaveLength(4);
    expect(t.round.rips).toHaveLength(1);
    t.rip("T");
    t.rip("P");
    expect(t.try({ type: "CHALLENGE", playerId: "b", letter: "P" })).toMatch(/failed/);
  });

  it("with two players only a concession knocks someone out", () => {
    const stand = setup(["a", "b"]);
    stand.by("b", { type: "CHALLENGE", letter: "S" });
    stand.expire();
    expect(stand.round.phase).toBe("turn");
    const concede = setup(["a", "b"]);
    concede.by("b", { type: "CHALLENGE", letter: "S" });
    concede.by("a", { type: "VOTE", ok: false });
    expect(concede.round.winnerId).toBe("b");
  });

  it("only applies to the latest answer, once, and never your own", () => {
    const t = setup();
    expect(t.try({ type: "CHALLENGE", playerId: "a", letter: "S" })).toMatch(/yourself/);
    t.rip("T");
    expect(t.try({ type: "CHALLENGE", playerId: "c", letter: "S" })).toMatch(/Too late/);
    t.by("c", { type: "CHALLENGE", letter: "T" });
    t.expire();
    expect(t.try({ type: "CHALLENGE", playerId: "d", letter: "T" })).toMatch(/Too late/);
  });
});

describe("people coming and going", () => {
  const away = (playerId: string) => ({ type: "SET_CONNECTED", playerId, isConnected: false }) as const;

  it("moves on when the player on the clock leaves, and hands off the host", () => {
    const t = new Table(["a", "b", "c"]);
    t.start();
    t.act(away("a"));
    expect(t.state.hostId).toBe("b");
    expect(t.round.turnId).toBe("b");
    t.act({ type: "JOIN", playerId: "a", name: "a" });
    expect(t.round.alive).toEqual(["b", "c"]);
  });

  it("survives leavers in the middle of a vote", () => {
    for (const leaver of ["a", "b", "c", "d"]) {
      const t = new Table(["a", "b", "c", "d"]);
      t.start();
      t.rip("S");
      t.by("b", { type: "CHALLENGE", letter: "S" });
      t.act(away(leaver));
      expect(t.round.alive).not.toContain(leaver);
      expect(t.round.alive).toContain(t.round.turnId);
      t.expire();
      expect(t.round.alive).toContain(t.round.turnId);
    }
  });

  it("ends the round if everyone else leaves, then returns to the lobby", () => {
    const t = new Table(["a", "b"], { winsNeeded: 3 });
    t.start();
    t.rip("S");
    t.by("b", { type: "CHALLENGE", letter: "S" });
    t.act(away("b"));
    expect(t.round.winnerId).toBe("a");
    t.act(away("a"));
    t.expire();
    expect(t.state.phase).toBe("lobby");
  });

  it("deals late joiners into the next round", () => {
    const t = new Table(["a", "b"]);
    t.start();
    t.act({ type: "JOIN", playerId: "z", name: "a" });
    expect(t.state.players[2].name).toBe("a 2");
    expect(t.round.order).toEqual(["a", "b"]);
    t.expire();
    t.expire();
    expect(t.round.phase).toBe("intro");
    expect([...t.round.order].sort()).toEqual(["a", "b", "z"]);
    expect(t.round.turnId).toBe("b");
  });
});

describe("the game", () => {
  it("ends at the winning score and can be replayed", () => {
    const t = new Table(["a", "b"], { winsNeeded: 1 });
    t.start();
    t.expire();
    t.by("a", { type: "NEXT_ROUND" });
    expect(t.state.phase).toBe("gameover");
    t.by("a", { type: "REMATCH" });
    expect(t.state.phase).toBe("lobby");
    expect(t.state.players.every((p) => p.score === 0)).toBe(true);
  });

  it("lets only the host run things, and swap only before the round starts", () => {
    const t = new Table(["a", "b"]);
    expect(t.try({ type: "START_GAME", playerId: "b" })).toMatch(/host/);
    t.by("a", { type: "START_GAME" });
    const before = t.round.category;
    t.now += 2000;
    t.by("a", { type: "SWAP_CATEGORY" });
    expect(t.round.category).not.toBe(before);
    expect(t.round.phaseEndsAt).toBe(t.now + INTRO_MS);
    t.expire();
    expect(t.try({ type: "SWAP_CATEGORY", playerId: "a" })).toMatch(/Too late/);
  });

  it("clamps bad settings", () => {
    const t = new Table(["a", "b"], { turnTimer: 9999, winsNeeded: -4, level: "nope" as never, customText: 5 as never });
    expect(t.state.settings).toMatchObject({ turnTimer: 60, winsNeeded: 1, level: "easy", customText: "" });
  });
});

describe("categories", () => {
  it("has no duplicates", () => {
    const all = [...EASY, ...TRICKY].map((c) => c.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
  });
  it("mixes in or switches to the host's own", () => {
    expect(parseCustom(" Things in Dan's car \n\nthings in dan's car\nInside jokes")).toEqual(["Things in Dan's car", "Inside jokes"]);
    const s = { ...DEFAULT_SETTINGS, customText: "Inside jokes" };
    expect(categoryPool(s)).toHaveLength(EASY.length + 1);
    expect(categoryPool({ ...s, customOnly: true })).toEqual(["Inside jokes"]);
    expect(categoryPool({ ...s, customText: " ", customOnly: true })).toEqual(EASY);
  });
  it("shows house categories only to the host", () => {
    const t = new Table(["a", "b"], { customText: "Inside jokes" });
    expect(viewFor(t.state, "a").settings.customText).toBe("Inside jokes");
    expect(viewFor(t.state, "b")).toMatchObject({ customCount: 1, settings: { customText: "" } });
  });
});
