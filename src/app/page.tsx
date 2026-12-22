"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CODE_LENGTH, fetchRoom, getSavedName, isValidCode, newRoomCode, normalizeCode, saveName } from "@/components/identity";
import { MAX_NAME_LENGTH } from "@/game/types";

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [typedCode, setCode] = useState("");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read the fields themselves, not just React state: autofill can fill them without a typing event.
  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => setName(getSavedName()), []);

  const go = async (kind: "create" | "join") => {
    const typed = (nameRef.current?.value ?? name).trim();
    if (!typed) {
      setError("Enter your name first.");
      nameRef.current?.focus();
      return;
    }
    const code = normalizeCode(codeRef.current?.value ?? typedCode);
    if (kind === "join" && !isValidCode(code)) return setError(`Room codes are ${CODE_LENGTH} letters.`);
    saveName(typed);
    setBusy(kind);
    setError(null);
    try {
      if (kind === "join") {
        if ((await fetchRoom(code)).exists) return router.push(`/room/${code}`);
        setError(`No room called ${code}. Check the code with your host.`);
      } else {
        // Codes are random; make sure we don't land in someone else's room.
        for (let i = 0; i < 6; i++) {
          const room = newRoomCode();
          if (!(await fetchRoom(room)).exists) return router.push(`/room/${room}?new`);
        }
        setError("Couldn't find a free room. Try again.");
      }
    } catch {
      setError("Can't reach the game server. Check your connection and try again.");
    }
    setBusy(null);
  };

  return (
    <main className="mx-auto flex max-w-md flex-col gap-8 px-4 py-8">
      <section className="flyer px-5 pb-6 pt-8">
        <h1 className="text-center font-display text-6xl leading-[0.95]">
          Letter
          <br />
          Rip
        </h1>
        <p className="mx-auto mt-4 max-w-[30ch] text-center text-lg leading-snug">
          Say a word. Rip off its letter. Pass the panic to the next person.
        </p>

        <label className="mt-6 block font-bold">
          Your name
          <input
            ref={nameRef}
            value={name}
            maxLength={MAX_NAME_LENGTH}
            autoComplete="nickname"
            onChange={(e) => setName(e.target.value)}
            className="field mt-1 font-normal"
          />
        </label>
        <button onClick={() => go("create")} disabled={busy !== null} className="btn btn-ink mt-3 w-full">
          {busy === "create" ? "Creating…" : "Create a room"}
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void go("join");
          }}
          className="mt-6 flex items-end gap-2"
        >
          <label className="min-w-0 flex-1 font-bold">
            Or join with a code
            <input
              ref={codeRef}
              value={typedCode}
              onChange={(e) => setCode(normalizeCode(e.target.value))}
              autoCapitalize="characters"
              autoComplete="off"
              className="field mt-1 text-center font-display tracking-[0.3em]"
            />
          </label>
          <button disabled={busy !== null} className="btn btn-line">
            {busy === "join" ? "Joining…" : "Join"}
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-4 bg-ink px-3 py-2 font-medium text-flyer">
            {error}
          </p>
        )}
      </section>

      <section id="how-to-play" className="px-1 leading-relaxed text-chalk-dim">
        <h2 className="mb-2 text-lg font-bold text-chalk">How to play</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Get together in a room or on a call. Everyone joins on their own phone.</li>
          <li>A category goes up. On your turn, say something that fits it out loud, then rip off the letter it starts with.</li>
          <li>Ripped letters are gone. If your clock runs out, so are you.</li>
          <li>Heard a bad answer? Challenge it before the next letter goes. The clock stops and everyone votes. Lose, and you can&apos;t challenge again that round.</li>
          <li>Run out of letters and a fresh sheet goes up with a faster clock.</li>
          <li>Last one in wins the round. First to 3 rounds wins the game.</li>
        </ol>
      </section>
    </main>
  );
}
