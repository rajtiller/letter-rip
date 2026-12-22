"use client";

import PartySocket from "partysocket";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, PlayerView, ServerMessage } from "@/game/protocol";
import type { ClientAction } from "@/game/types";
import { getSecret, PARTYKIT_HOST } from "./identity";

export type Dispatch = (action: ClientAction) => void;

/** Connects to the room server, keeps your seat, and returns what you're allowed to see. */
export function useRoom(code: string, name: string) {
  const [view, setView] = useState<PlayerView | null>(null);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const socket = useRef<PartySocket | null>(null);
  /** serverNow - Date.now(): countdowns follow the server's clock, not this device's. */
  const [clockOffset, setClockOffset] = useState(0);
  const nameRef = useRef(name);
  nameRef.current = name;

  const send = useCallback((msg: ClientMessage) => {
    const ws = socket.current;
    // Never queue: a tap replayed after reconnecting would land in a different turn.
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  useEffect(() => {
    const ws = new PartySocket({ host: PARTYKIT_HOST, room: code, query: { secret: getSecret() } });
    socket.current = ws;
    ws.addEventListener("open", () => {
      setOnline(true);
      // (Re)claim a seat on every connect; the server treats a returning player as a rejoin.
      send({ t: "join", name: nameRef.current });
    });
    ws.addEventListener("close", () => setOnline(false));
    ws.addEventListener("message", (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.t === "view") {
        setClockOffset(msg.serverNow - Date.now());
        setView(msg.view);
      } else if (msg.t === "error") {
        setError(msg.message);
      }
    });
    return () => {
      ws.close();
      socket.current = null;
    };
  }, [code, send]);

  useEffect(() => {
    if (!error) return;
    const id = setTimeout(() => setError(null), 3000);
    return () => clearTimeout(id);
  }, [error]);

  const dispatch = useCallback<Dispatch>((action) => send({ t: "action", action }), [send]);
  const join = useCallback((newName: string) => send({ t: "join", name: newName }), [send]);
  return { view, online, error, clockOffset, dispatch, join };
}
