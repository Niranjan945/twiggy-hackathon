import { calledIn } from "./words";

/** Sarvam takes 30 seconds. */
const LONGEST_MS = 25_000;
/** Nobody spoke: back to sleep. Nothing is sent then. */
const PATIENCE_MS = 7_000;
const PAUSE_MS = 1_100;
const FORMATS = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

/** Records until the person stops talking. Null when nobody spoke, or when it was cancelled. */
export async function record(signal: AbortSignal, onLevel: (level: number) => void): Promise<Blob | null> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
  const audio = new AudioContext();
  const close = () => { stream.getTracks().forEach((t) => t.stop()); void audio.close().catch(() => {}); onLevel(0); };
  if (signal.aborted) { close(); return null; }
  void audio.resume();
  const meter = audio.createAnalyser();
  meter.fftSize = 1024;
  audio.createMediaStreamSource(stream).connect(meter);
  const wave = new Float32Array(meter.fftSize);
  const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
  const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 });
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size > 0) parts.push(e.data); };
  return new Promise((resolve) => {
    const began = performance.now();
    let noise = 0.004, loud = 0, last = 0, spoke = false;
    const timer = setInterval(() => {
      meter.getFloatTimeDomainData(wave);
      const level = Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length);
      const now = performance.now();
      onLevel(Math.min(1, level * 9));
      const speech = level > Math.max(0.008, noise * 2.4);
      // The room's own sound, learned while nobody talks.
      if (!speech) noise = noise * 0.95 + level * 0.05;
      loud = speech ? loud + 1 : Math.max(0, loud - 1);
      if (speech) last = now;
      // A door or a click is shorter than a word.
      if (loud >= 4) spoke = true;
      if (signal.aborted || (spoke ? now - last > PAUSE_MS : now - began > PATIENCE_MS) || now - began > LONGEST_MS) { clearInterval(timer); recorder.stop(); }
    }, 50);
    recorder.onstop = () => { close(); resolve(spoke && !signal.aborted && parts.length > 0 ? new Blob(parts, { type: recorder.mimeType || mimeType }) : null); };
    recorder.start();
  });
}

type Heard = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type Recogniser = { lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number; start: () => void; abort: () => void; onresult: ((e: Heard) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
/** The browser's own listening. Chrome, Edge and Safari have it. */
const recogniser = (): (new () => Recogniser) | undefined => {
  const w = window as unknown as Record<string, (new () => Recogniser) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canWake = () => recogniser() !== undefined;

/** Waits for "Genie", without a sound. Reports the words that followed in the same breath, if any. */
export function waitForName(language: string, on: { heard: (command: string) => void; called: () => void; blocked: () => void; deaf: () => void }): () => void {
  const Recognition = recogniser();
  if (!Recognition) return () => {};
  let over = false, wait = 300;
  let pause: ReturnType<typeof setTimeout> | undefined;
  let current: Recogniser | null = null;
  let command: string | null = null;
  const stop = () => { over = true; clearTimeout(pause); if (current) { current.onresult = current.onend = current.onerror = null; current.abort(); } };
  const finish = () => { const words = command ?? ""; stop(); on.heard(words); };
  const begin = () => {
    if (over) return;
    // A page in the background must not listen.
    if (document.hidden) { pause = setTimeout(begin, 1_000); return; }
    const ear = current = new Recognition();
    ear.lang = language;
    ear.continuous = ear.interimResults = true;
    // The name is often only the second or third guess.
    ear.maxAlternatives = 5;
    let from = 0;
    ear.onresult = (e) => {
      wait = 300;
      // One sentence arrives in several pieces, so read the last few together, and after the call everything since then.
      if (command === null) from = Math.max(0, e.results.length - 3);
      const pieces = Array.from(e.results).slice(from);
      const said = calledIn(pieces.map((piece) => Array.from(piece, (guess) => guess.transcript)));
      if (said === null) { if (command === null) return; } else { if (command === null) on.called(); command = said; }
      const final = pieces.every((piece) => piece.isFinal);
      clearTimeout(pause);
      pause = setTimeout(finish, command === "" ? 900 : final ? 500 : 1_300);
    };
    ear.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") { stop(); on.blocked(); }
      else if (e.error !== "no-speech" && e.error !== "aborted") { wait = Math.min(30_000, wait * 2); on.deaf(); }
    };
    // Browsers end a silent session by themselves after a while.
    ear.onend = () => { if (!over && command === null) pause = setTimeout(begin, wait); };
    try { ear.start(); } catch { pause = setTimeout(begin, wait = Math.min(30_000, wait * 2)); }
  };
  const hide = () => { if (document.hidden && command === null) current?.abort(); };
  document.addEventListener("visibilitychange", hide);
  begin();
  return () => { document.removeEventListener("visibilitychange", hide); stop(); };
}

/** One sentence through the browser, for people who are not signed in: our own speech service needs an account. */
export function dictate(language: string, signal: AbortSignal, onWords: (text: string) => void): Promise<string | null> {
  const Recognition = recogniser();
  if (!Recognition) return Promise.resolve(null);
  return new Promise((resolve) => {
    const ear = new Recognition();
    let text = "";
    ear.lang = language;
    ear.continuous = false;
    ear.interimResults = true;
    ear.onresult = (e) => { text = Array.from(e.results, (r) => r[0]!.transcript).join(" ").trim(); onWords(text); };
    ear.onerror = () => {};
    ear.onend = () => resolve(signal.aborted ? null : text || null);
    signal.addEventListener("abort", () => ear.abort(), { once: true });
    try { ear.start(); } catch { resolve(null); }
  });
}

const WOMAN = /female|heera|neerja|swara|kalpana|shruti|zira|aria|jenny|samantha|veena|lekha|google (?!uk english male)/i;
/** Says one sentence with the browser's own voice, a woman's where there is one. False when there is no voice for the language. */
export function browserVoice(text: string, language: string, signal: AbortSignal): Promise<boolean> {
  const speech = window.speechSynthesis;
  const voices = speech?.getVoices().filter((v) => v.lang.replace("_", "-").startsWith(language.slice(0, 2))) ?? [];
  const here = voices.filter((v) => v.lang.replace("_", "-") === language);
  const voice = here.find((v) => WOMAN.test(v.name)) ?? voices.find((v) => WOMAN.test(v.name)) ?? here[0] ?? voices[0];
  if (!voice || signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    // Some browsers never report the end.
    const limit = setTimeout(() => { speech.cancel(); resolve(true); }, 9_000);
    const done = () => { clearTimeout(limit); resolve(true); };
    const words = new SpeechSynthesisUtterance(text);
    words.voice = voice;
    words.lang = voice.lang;
    words.onend = words.onerror = done;
    signal.addEventListener("abort", () => { speech.cancel(); done(); }, { once: true });
    speech.speak(words);
  });
}
