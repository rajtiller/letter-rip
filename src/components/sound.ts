"use client";

import { storageGet, storageSet } from "./identity";

/**
 * Small synthesized sounds, so there are no audio files to load. Browsers only
 * allow audio after a user gesture, so the context is created on the first tap.
 */
const MUTE_KEY = "lr:muted";
let ctx: AudioContext | null = null;
let muted = false;

if (typeof window !== "undefined") {
  muted = storageGet(MUTE_KEY) === "1";
  const unlock = () => {
    try {
      ctx ??= new AudioContext();
      void ctx.resume();
    } catch {
      // No Web Audio: stay silent.
    }
  };
  window.addEventListener("pointerdown", unlock, { capture: true });
  window.addEventListener("keydown", unlock, { capture: true });
}

export const isMuted = () => muted;
export function setMuted(value: boolean) {
  muted = value;
  storageSet(MUTE_KEY, value ? "1" : "0");
}

function envelope(at: number, dur: number, gain: number) {
  const amp = ctx!.createGain();
  amp.gain.setValueAtTime(gain, at);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  amp.connect(ctx!.destination);
  return amp;
}

function tone(freq: number, delay = 0, dur = 0.12, type: OscillatorType = "triangle", gain = 0.09) {
  if (muted || ctx?.state !== "running") return;
  const at = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  osc.connect(envelope(at, dur, gain));
  osc.start(at);
  osc.stop(at + dur);
}

/** Paper tearing: a short burst of noise with a rising filter. */
function tear() {
  if (muted || ctx?.state !== "running") return;
  const dur = 0.2;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (Math.random() < 0.6 ? 1 : 0.2);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(1500, ctx.currentTime);
  filter.frequency.linearRampToValueAtTime(5000, ctx.currentTime + dur);
  src.connect(filter).connect(envelope(ctx.currentTime, dur, 0.35));
  src.start();
}

export const sfx = {
  tear,
  tick: () => tone(1100, 0, 0.05, "square", 0.04),
  yourTurn: () => [660, 880].forEach((f, i) => tone(f, i * 0.08)),
  out: () => [300, 220, 150].forEach((f, i) => tone(f, i * 0.11, 0.18, "sawtooth", 0.05)),
  challenge: () => [440, 440].forEach((f, i) => tone(f, i * 0.14, 0.1, "square", 0.05)),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, 0.22)),
};

export function buzz(ms = 40) {
  if (!muted && typeof navigator !== "undefined") navigator.vibrate?.(ms);
}
