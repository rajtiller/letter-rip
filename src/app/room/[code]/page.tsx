"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { GameOver, Play, TopBar } from "@/components/Game";
import { fetchRoom, getSavedName, isValidCode, normalizeCode, saveName } from "@/components/identity";
import { Lobby } from "@/components/Lobby";
import { useRoom } from "@/components/useRoom";
import type { RoomInfo } from "@/game/protocol";
import { MAX_NAME_LENGTH } from "@/game/types";

type Lookup = { state: "checking" } | { state: "found"; info: RoomInfo | null } | { state: "missing" } | { state: "unreachable" };

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const code = normalizeCode(params.code ?? "");
  const [name, setName] = useState<string | null>(null);
  const [lookup, setLookup] = useState<Lookup>({ state: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => setName(getSavedName()), []);

  useEffect(() => {
    if (!isValidCode(code)) return;
    // "?new" comes from Create a room on the home page: the room is ours to start.
    if (new URLSearchParams(window.location.search).has("new")) return setLookup({ state: "found", info: null });
    let cancelled = false;
    setLookup({ state: "checking" });
    fetchRoom(code).then(
      (info) => !cancelled && setLookup(info.exists ? { state: "found", info } : { state: "missing" }),
      () => !cancelled && setLookup({ state: "unreachable" }),
    );
    return () => void (cancelled = true);
  }, [code, attempt]);

  if (!isValidCode(code)) return <Message title="That room code doesn't look right">Room codes are 3 letters.</Message>;
  if (name === null || lookup.state === "checking") return <Message title={`Finding room ${code}…`} />;
  if (lookup.state === "unreachable") {
    return (
      <Message title="Can't reach the game server" action="Try again" onAction={() => setAttempt((n) => n + 1)}>
        Check your internet connection.
      </Message>
    );
  }
  if (lookup.state === "missing") {
    return (
      <Message title={`No game in room ${code}`} action={`Start a game in room ${code}`} onAction={() => setLookup({ state: "found", info: null })}>
        Check the code with whoever invited you. Rooms are cleared after 2 hours with nobody in them.
      </Message>
    );
  }
  if (!name) return <NameGate code={code} info={lookup.info} onDone={setName} />;
  return <OnlineRoom code={code} name={name} onRename={setName} />;
}

function OnlineRoom({ code, name, onRename }: { code: string; name: string; onRename: (name: string) => void }) {
  const router = useRouter();
  const { view, online, error, clockOffset, dispatch, join } = useRoom(code, name);
  const [inviteUrl, setInviteUrl] = useState("");
  useEffect(() => {
    setInviteUrl(`${window.location.origin}/room/${code}`);
    // Once in, a refresh should rejoin the room, not start it again.
    if (window.location.search) window.history.replaceState(null, "", `/room/${code}`);
  }, [code]);

  if (!view) return <Message title={`Joining room ${code}…`}>{!online && "Still trying to reach the game server."}</Message>;

  const toast = !online ? "Connection lost. Reconnecting…" : error;
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 px-4 pb-10 pt-2">
      <TopBar
        view={view}
        onQuit={() => {
          dispatch({ type: "LEAVE" });
          router.push("/");
        }}
      />
      {toast && (
        <p role="alert" className="fixed inset-x-4 top-3 z-30 mx-auto max-w-md bg-ink px-4 py-3 text-center font-medium text-flyer">
          {toast}
        </p>
      )}
      {view.isSpectator && view.players.length > 0 && error === null && online && <p className="text-chalk-dim">You&apos;re watching. This room is full.</p>}
      {view.phase === "lobby" && (
        <Lobby
          view={view}
          dispatch={dispatch}
          inviteUrl={inviteUrl}
          onRename={(newName) => {
            saveName(newName);
            onRename(newName);
            join(newName);
          }}
        />
      )}
      {view.phase === "playing" && <Play view={view} dispatch={dispatch} clockOffset={clockOffset} />}
      {view.phase === "gameover" && <GameOver view={view} dispatch={dispatch} />}
    </main>
  );
}

function NameGate({ code, info, onDone }: { code: string; info: RoomInfo | null; onDone: (name: string) => void }) {
  const [error, setError] = useState(false);
  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <form
        className="flyer flex flex-col gap-3 px-5 pb-6 pt-8"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          // Read the field itself: autofill can fill it without a typing event.
          const value = String(new FormData(e.currentTarget).get("name") ?? "").trim();
          if (!value) return setError(true);
          saveName(value);
          onDone(value);
        }}
      >
        <h1 className="font-display text-3xl">Join room {code}</h1>
        {info?.phase === "playing" && <p>A round is on. You&apos;ll be dealt into the next one.</p>}
        <label className="font-bold">
          Your name
          <input name="name" autoFocus maxLength={MAX_NAME_LENGTH} autoComplete="nickname" aria-invalid={error} onChange={() => setError(false)} className="field mt-1 font-normal" />
        </label>
        {error && <p role="alert">Type your name first.</p>}
        <button className="btn btn-ink">Join</button>
        <a href="/#how-to-play" className="self-center py-2 underline underline-offset-4">
          How to play
        </a>
      </form>
    </main>
  );
}

function Message({ title, children, action, onAction }: { title: string; children?: React.ReactNode; action?: string; onAction?: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 px-5 text-center" aria-live="polite">
      <h1 className="font-display text-2xl">{title}</h1>
      {children && <p className="text-chalk-dim">{children}</p>}
      {action && (
        <button onClick={onAction} className="btn bg-flyer text-ink">
          {action}
        </button>
      )}
      <a href="/" className="py-2 underline underline-offset-4">
        Back to the start
      </a>
    </main>
  );
}
