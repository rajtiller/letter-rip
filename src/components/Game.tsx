"use client";

import { useEffect, useRef, useState } from "react";
import { INTRO_MS, lettersFor, turnMs, VOTE_MS } from "@/game/engine";
import type { PlayerView } from "@/game/protocol";
import type { Round } from "@/game/types";
import { buzz, isMuted, setMuted, sfx } from "./sound";
import type { Dispatch } from "./useRoom";

interface Props {
  view: PlayerView;
  dispatch: Dispatch;
  clockOffset: number;
}

const nameOf = (view: PlayerView, id: string | null | undefined) => view.players.find((p) => p.id === id)?.name ?? "Someone";

export function TopBar({ view, onQuit }: { view: PlayerView; onQuit: () => void }) {
  const [muted, setState] = useState(false);
  useEffect(() => setState(isMuted()), []);
  return (
    <header className="flex items-center justify-between gap-2 text-sm text-chalk-dim">
      <p>
        <span className="font-display text-base text-flyer">Letter Rip</span> &nbsp;{view.roomCode}
        {view.phase === "playing" && `, round ${view.roundNumber}`}
      </p>
      <div className="flex">
        <button
          onClick={() => {
            setMuted(!muted);
            setState(!muted);
          }}
          className="min-h-11 px-2 underline underline-offset-4 hover:text-chalk"
        >
          {muted ? "Sound on" : "Mute"}
        </button>
        <button onClick={onQuit} className="min-h-11 px-2 underline underline-offset-4 hover:text-chalk">
          Leave
        </button>
      </div>
    </header>
  );
}

export function Play({ view, dispatch, clockOffset }: Props) {
  const round = view.round!;
  const me = view.viewerId;
  const myTurn = round.phase === "turn" && round.turnId === me;
  const total = round.phase === "intro" ? INTRO_MS : round.phase === "challenge" ? VOTE_MS : turnMs(view.settings, round.sheet);
  const left = useTimeLeft(round.phaseEndsAt, clockOffset);
  useSounds(view, left);
  useWakeLock();

  const letters = lettersFor(view.settings);
  const rip = (letter: string) => {
    if (!myTurn || round.rips.some((r) => r.letter === letter)) return;
    buzz();
    dispatch({ type: "RIP", letter });
  };

  // On a laptop, pressing the letter's key rips it.
  const ripRef = useRef(rip);
  ripRef.current = rip;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[a-z]$/i.test(e.key)) ripRef.current(e.key.toUpperCase());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (round.phase === "result") return <Result view={view} round={round} dispatch={dispatch} left={left} />;

  return (
    <div className="flex flex-col gap-4">
      <Seats view={view} round={round} />

      <section aria-label="The sheet">
        <div className="flyer animate-slap px-4 pb-3 pt-6 text-center" key={`${view.roundNumber}-${round.category}-${round.sheet}`}>
          <div className="flex min-h-[4.5rem] items-center justify-center">
            <h1 className={`text-balance font-display leading-[1.05] ${round.category.length > 34 ? "text-2xl" : "text-3xl"}`}>{round.category}</h1>
          </div>
          <Clock left={left} total={total} urgent={round.phase === "turn"} />
          <p className={`mt-2 px-2 py-1 text-lg font-bold ${myTurn ? "bg-ink text-flyer" : ""}`} aria-live="polite">
            {status(view, round)}
          </p>
        </div>

        <div className="grid grid-cols-6 sm:grid-cols-8">
          {letters.map((letter) => {
            const gone = round.rips.find((r) => r.letter === letter);
            return (
              <div key={`${round.sheet}-${letter}`} className="tab-slot">
                {gone && (
                  <span className="stub">
                    <b className="block text-base">{letter}</b>
                    <span className="block truncate px-0.5">{nameOf(view, gone.playerId)}</span>
                  </span>
                )}
                <button
                  disabled={!myTurn || !!gone}
                  onClick={() => rip(letter)}
                  aria-label={gone ? `${letter}, gone` : `Rip ${letter}`}
                  aria-hidden={!!gone}
                  className={`tab text-ink ${gone ? "tab-ripped" : myTurn ? "" : "tab-idle"}`}
                >
                  {letter}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <Below view={view} round={round} dispatch={dispatch} />
      {round.phase === "challenge" && <Vote view={view} round={round} dispatch={dispatch} left={left} />}
    </div>
  );
}

function status(view: PlayerView, round: Round): string {
  const me = view.viewerId;
  if (round.phase === "challenge") return "Clock stopped";
  if (round.phase === "intro") return round.turnId === me ? "Get ready, you're first" : `${nameOf(view, round.turnId)} goes first`;
  return round.turnId === me ? "Your turn! Say it, then rip it" : `${nameOf(view, round.turnId)}'s turn`;
}

function Clock({ left, total, urgent }: { left: number; total: number; urgent: boolean }) {
  const hot = urgent && left <= 3000;
  return (
    <div className="flex items-center gap-3" role="timer" aria-label={`${Math.ceil(left / 1000)} seconds left`}>
      <div className="h-4 flex-1 bg-ink/15">
        <div className={`h-full origin-left ${hot ? "bg-hot" : "bg-ink"}`} style={{ transform: `scaleX(${Math.min(1, left / total)})` }} />
      </div>
      <span className={`w-10 text-right font-display text-3xl tabular-nums ${hot ? "text-hot" : ""}`}>{Math.ceil(left / 1000)}</span>
    </div>
  );
}

/** Everyone at the table in turn order: who's up, who's out, who's winning. */
function Seats({ view, round }: { view: PlayerView; round: Round }) {
  const waiting = view.players.filter((p) => !round.order.includes(p.id)).map((p) => p.id);
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Players">
      {[...round.order, ...waiting].map((id) => {
        const p = view.players.find((x) => x.id === id);
        if (!p) return null;
        const out = !round.alive.includes(id);
        const up = id === round.turnId && !out;
        return (
          <li key={id} className={`flex items-center gap-1.5 ${up ? "font-bold text-flyer" : out ? "text-chalk-dim line-through" : ""}`}>
            <span className="max-w-32 truncate">{id === view.viewerId ? "You" : p.name}</span>
            <span className="tabular-nums" aria-label={`${p.score} rounds won`}>
              {p.score}
            </span>
            <span className="sr-only">{up ? "up now" : out ? (waiting.includes(id) ? "joins next round" : "out") : ""}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Below({ view, round, dispatch }: { view: PlayerView; round: Round; dispatch: Dispatch }) {
  const me = view.viewerId;
  const last = round.lastRip;
  const canChallenge = round.phase === "turn" && last && last.playerId !== me && !view.isSpectator && !round.challengeSpent.includes(me);
  const sitting = !view.isSpectator && !round.alive.includes(me);
  return (
    <div className="flex min-h-24 flex-col items-center gap-2 text-center">
      {canChallenge && (
        <button onClick={() => dispatch({ type: "CHALLENGE", letter: last.letter })} className="btn btn-line w-full text-chalk">
          Challenge {nameOf(view, last.playerId)}&apos;s {last.letter}
        </button>
      )}
      {round.phase === "intro" && view.isHost && (
        <button onClick={() => dispatch({ type: "SWAP_CATEGORY" })} className="btn btn-line">
          Swap category
        </button>
      )}
      {round.notice && <p aria-live="polite">{round.notice}</p>}
      {sitting && (
        <p className="text-chalk-dim">
          {round.order.includes(me) ? "You're out this round, but you can still challenge and vote." : "You're in from the next round."}
        </p>
      )}
    </div>
  );
}

function Vote({ view, round, dispatch, left }: { view: PlayerView; round: Round; dispatch: Dispatch; left: number }) {
  const c = round.challenge!;
  const me = view.viewerId;
  const accused = c.againstId === me;
  const mine = c.votes[me];
  const canVote = !view.isSpectator && c.byId !== me;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => panel.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-wall-deep/80 p-4 sm:items-center">
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="vote-title" className="flyer animate-slap w-full max-w-md px-5 pb-6 pt-8 outline-none">
        <h2 id="vote-title" className="font-display text-2xl leading-tight">
          {accused ? `${nameOf(view, c.byId)} says your ${c.letter} doesn't count` : `Does ${nameOf(view, c.againstId)}'s ${c.letter} count?`}
        </h2>
        <p className="mt-2 text-lg">
          {round.category}. {accused ? "Make your case." : c.byId === me ? "Say why it doesn't." : `${nameOf(view, c.byId)} says no.`}
        </p>
        {canVote && (
          <div className="mt-4 grid grid-cols-2 gap-3">
            {([true, false] as const).map((ok) => (
              <button
                key={String(ok)}
                aria-pressed={mine === ok}
                onClick={() => dispatch({ type: "VOTE", ok })}
                className={`btn ${mine === ok ? "btn-ink" : "btn-line"}`}
              >
                {ok ? "It counts" : accused ? "Fair, I'm out" : "No way"}
              </button>
            ))}
          </div>
        )}
        <p className="mt-4 tabular-nums">
          {Object.keys(c.votes).length} of {view.players.filter((p) => p.isConnected).length} voted, {Math.ceil(left / 1000)}s left. A tie means it counts.
        </p>
      </div>
    </div>
  );
}

function Result({ view, round, dispatch, left }: { view: PlayerView; round: Round; dispatch: Dispatch; left: number }) {
  const won = round.winnerId === view.viewerId;
  const over = view.players.some((p) => p.score >= view.settings.winsNeeded);
  return (
    <div className="flex flex-col gap-6">
      <section className="flyer animate-slap px-5 pb-7 pt-9 text-center">
        <p className="text-lg">{round.category}</p>
        <h1 className="mt-2 break-words font-display text-4xl leading-tight">{won ? "You win the round" : `${nameOf(view, round.winnerId)} wins the round`}</h1>
        {round.notice && <p className="mt-3">{round.notice}</p>}
      </section>
      <Scores view={view} />
      {view.isHost ? (
        <button onClick={() => dispatch({ type: "NEXT_ROUND" })} className="btn bg-flyer text-ink">
          {over ? "See the final scores" : "Next round"} ({Math.ceil(left / 1000)})
        </button>
      ) : (
        <p className="text-center tabular-nums">
          {over ? "Final scores" : "Next round"} in {Math.ceil(left / 1000)}…
        </p>
      )}
    </div>
  );
}

function Scores({ view }: { view: PlayerView }) {
  const sorted = [...view.players].sort((a, b) => b.score - a.score);
  return (
    <ol className="divide-y divide-wall-line text-lg">
      {sorted.map((p) => (
        <li key={p.id} className="flex min-h-12 items-center justify-between gap-3">
          <span className={`truncate ${p.id === view.viewerId ? "font-bold" : ""}`}>{p.name}</span>
          <span className="shrink-0 tabular-nums">
            {p.score} of {view.settings.winsNeeded}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function GameOver({ view, dispatch }: { view: PlayerView; dispatch: Dispatch }) {
  const winner = [...view.players].sort((a, b) => b.score - a.score)[0];
  useEffect(() => sfx.win(), []);
  return (
    <div className="flex flex-col gap-6">
      <section className="flyer animate-slap px-5 pb-8 pt-10 text-center">
        <h1 className="break-words font-display text-5xl leading-none">{winner?.id === view.viewerId ? "You win!" : `${winner?.name} wins!`}</h1>
        <p className="mt-4 text-lg">
          {view.roundNumber} {view.roundNumber === 1 ? "round" : "rounds"} played
        </p>
      </section>
      <Scores view={view} />
      {view.isHost ? (
        <button onClick={() => dispatch({ type: "REMATCH" })} className="btn bg-flyer text-ink">
          Play again
        </button>
      ) : (
        <p className="text-center">Waiting for {nameOf(view, view.hostId)} to set up another game…</p>
      )}
    </div>
  );
}

function useTimeLeft(endsAt: number, clockOffset: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, []);
  // A new deadline can arrive between ticks; never show time from before it did.
  return Math.max(0, endsAt - Math.max(now, Date.now()) - clockOffset);
}

function useSounds(view: PlayerView, left: number) {
  const round = view.round!;
  const me = view.viewerId;
  const seconds = round.phase === "turn" ? Math.ceil(left / 1000) : 0;
  useEffect(() => {
    if (seconds >= 1 && seconds <= 3) sfx.tick();
  }, [seconds]);
  const prev = useRef(round);
  useEffect(() => {
    const was = prev.current;
    prev.current = round;
    if (was === round) return;
    if (round.lastRip && (was.lastRip?.letter !== round.lastRip.letter || was.sheet !== round.sheet)) sfx.tear();
    if (round.phase === "challenge" && was.phase !== "challenge") sfx.challenge();
    if (round.phase === "result" && was.phase !== "result") sfx.win();
    else if (round.alive.length < was.alive.length && was.category === round.category) sfx.out();
    if (round.phase === "turn" && round.turnId === me && (was.turnId !== me || was.phase !== "turn")) {
      sfx.yourTurn();
      buzz(80);
    }
  }, [round, me]);
}

/** Keeps phones awake during a round; most of the game is waiting for your turn. */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const get = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock?.request("screen");
        if (done) void lock?.release();
      } catch {
        // Not supported or refused (low battery): the screen just behaves as usual.
      }
    };
    void get();
    document.addEventListener("visibilitychange", get);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", get);
      void lock?.release().catch(() => {});
    };
  }, []);
}
