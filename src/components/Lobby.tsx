"use client";

import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { MAX_PLAYERS, MIN_PLAYERS } from "@/game/engine";
import type { PlayerView } from "@/game/protocol";
import { MAX_CUSTOM_LENGTH, MAX_NAME_LENGTH, type Settings } from "@/game/types";
import type { Dispatch } from "./useRoom";

export function Lobby({ view, dispatch, inviteUrl, onRename }: { view: PlayerView; dispatch: Dispatch; inviteUrl: string; onRename: (name: string) => void }) {
  const [copied, setCopied] = useState(false);
  const here = view.players.filter((p) => p.isConnected).length;
  const host = view.players.find((p) => p.id === view.hostId);

  const share = async () => {
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: "Letter Rip", text: `Join my game: room ${view.roomCode}`, url: inviteUrl });
        return;
      }
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Share sheet dismissed or clipboard blocked: the code is on screen anyway.
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flyer flex items-center gap-4 px-5 pb-5 pt-7">
        <div className="min-w-0 flex-1">
          <p className="font-bold">Room code</p>
          <p className="font-display text-5xl tracking-wider">{view.roomCode}</p>
          <button onClick={share} className="mt-2 min-h-11 font-bold underline underline-offset-4">
            {copied ? "Link copied" : "Share the link"}
          </button>
        </div>
        {inviteUrl && (
          <QRCodeSVG value={inviteUrl} size={124} marginSize={3} title={`QR code to join room ${view.roomCode}`} className="shrink-0" />
        )}
      </section>

      <section>
        <h2 className="mb-1 text-lg font-bold">
          Players{" "}
          <span className="font-normal text-chalk-dim">
            {view.players.length} of {MAX_PLAYERS}
          </span>
        </h2>
        <ul className="divide-y divide-wall-line">
          {view.players.map((p) => (
            <li key={p.id} className={`flex min-h-12 items-center gap-2 text-lg ${p.isConnected ? "" : "opacity-60"}`}>
              {p.id === view.viewerId ? <NameEditor name={p.name} onRename={onRename} /> : <span className="flex-1 truncate">{p.name}</span>}
              {!p.isConnected && <span className="text-sm">away</span>}
              {p.id === view.hostId && <span className="text-sm text-flyer">host</span>}
              {view.isHost && p.id !== view.viewerId && (
                <button
                  onClick={() => dispatch({ type: "REMOVE_PLAYER", targetId: p.id })}
                  aria-label={`Remove ${p.name}`}
                  className="min-h-11 px-2 text-sm text-chalk-dim underline underline-offset-4 hover:text-chalk"
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {view.isHost ? (
        <div>
          <button disabled={here < MIN_PLAYERS} onClick={() => dispatch({ type: "START_GAME" })} className="btn w-full bg-flyer text-ink">
            Start game
          </button>
          {here < MIN_PLAYERS && <p className="mt-2 text-center text-chalk-dim">You need at least one more player.</p>}
        </div>
      ) : (
        <p className="text-center text-lg">Waiting for {host?.name ?? "the host"} to start…</p>
      )}

      <SettingsForm view={view} onChange={(settings) => dispatch({ type: "UPDATE_SETTINGS", settings })} />
    </div>
  );
}

function SettingsForm({ view, onChange }: { view: PlayerView; onChange: (patch: Partial<Settings>) => void }) {
  const s = view.settings;
  const [custom, setCustom] = useState(s.customText);
  // Sync when host privileges (and customText) transfer to this player.
  useEffect(() => setCustom(s.customText), [s.customText]);
  return (
    <fieldset disabled={!view.isHost} className="flex flex-col gap-4">
      <legend className="mb-3 text-lg font-bold">
        Settings {!view.isHost && <span className="font-normal text-chalk-dim">(the host picks these)</span>}
      </legend>
      <Choice label="Seconds per turn" value={s.turnTimer} options={[[5, "5"], [10, "10"], [15, "15"], [20, "20"]]} onChange={(turnTimer) => onChange({ turnTimer })} />
      <Choice label="Rounds to win" value={s.winsNeeded} options={[[1, "1"], [3, "3"], [5, "5"], [7, "7"]]} onChange={(winsNeeded) => onChange({ winsNeeded })} />
      <Choice label="Categories" value={s.level} options={[["easy", "Easy"], ["mixed", "Mixed"], ["tricky", "Tricky"]]} onChange={(level) => onChange({ level })} />
      <Choice label="Q, X, Y and Z" value={s.allLetters} options={[[false, "Leave out"], [true, "Include"]]} onChange={(allLetters) => onChange({ allLetters })} />
      {view.isHost ? (
        <details>
          <summary className="min-h-11 py-2 font-medium">Add your own categories{view.customCount > 0 && ` (${view.customCount} added)`}</summary>
          <textarea
            value={custom}
            maxLength={MAX_CUSTOM_LENGTH}
            rows={5}
            aria-label="Your own categories, one per line"
            placeholder="One per line"
            onChange={(e) => setCustom(e.target.value)}
            onBlur={() => custom !== s.customText && onChange({ customText: custom })}
            className="field mt-1 text-ink"
          />
          {view.customCount > 0 && (
            <div className="mt-3">
              <Choice label="Play with" value={s.customOnly} options={[[false, "All"], [true, "Just mine"]]} onChange={(customOnly) => onChange({ customOnly })} />
            </div>
          )}
        </details>
      ) : (
        view.customCount > 0 && <p className="text-chalk-dim">The host added {view.customCount} of their own categories.</p>
      )}
    </fieldset>
  );
}

function Choice<T extends string | number | boolean>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-medium">{label}</span>
      <div className="flex">
        {options.map(([v, text]) => (
          <button
            key={text}
            type="button"
            role="radio"
            aria-checked={v === value}
            onClick={() => onChange(v)}
            className={`min-h-11 min-w-12 border-y-2 border-r-2 border-wall-line px-3 font-medium first:rounded-l first:border-l-2 last:rounded-r ${
              v === value ? "bg-chalk text-wall-deep" : "text-chalk"
            }`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function NameEditor({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [value, setValue] = useState<string | null>(null);
  if (value === null) {
    return (
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="truncate font-bold">{name}</span>
        <button onClick={() => setValue(name)} className="min-h-11 shrink-0 text-sm text-chalk-dim underline underline-offset-4 hover:text-chalk">
          Change name
        </button>
      </span>
    );
  }
  return (
    <form
      className="flex flex-1 gap-2 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onRename(value.trim());
        setValue(null);
      }}
    >
      <input autoFocus value={value} maxLength={MAX_NAME_LENGTH} onChange={(e) => setValue(e.target.value)} aria-label="Your name" className="field text-ink" />
      <button className="btn bg-chalk text-wall-deep">Save</button>
    </form>
  );
}
