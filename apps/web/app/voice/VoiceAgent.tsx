"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { call, hear, RequestError, speak } from "../api";
import { session, type Login } from "../rules";
import { Bold } from "../ui";
import { bridge, type Reply } from "./bridge";
import { browserVoice, canWake, dictate, record, waitForName } from "./ears";
import { LANGUAGES, PHRASES, type Language } from "./phrases";
import { isGoodbye, languageOf, wantsLanguage } from "./words";
import "./voice.css";

/** "asleep" hears only its name. "off" hears nothing until it is pressed. */
type State = "hidden" | "off" | "asleep" | "listening" | "thinking" | "speaking";

const LABEL: Record<State, string> = { hidden: "", off: "Talk to Genie", asleep: "Say “Hey Genie”", listening: "I’m listening", thinking: "One moment", speaking: "Tap to stop" };

/** Kept on this device. */
const kept = <T extends string>(key: string) => ({
  get: () => { try { return localStorage.getItem(`genie.${key}`) as T | null; } catch { return null; } },
  set: (value: T) => { try { localStorage.setItem(`genie.${key}`, value); } catch { /* Private browsing: ask again next time. */ } },
});
/** Whether Genie may wait for its name. */
const wakeSetting = kept<"on" | "off">("wake");
/** Genie's words as text, for people who cannot hear them. Off: the chat keeps them anyway. */
const captionSetting = kept<"on" | "off">("captions");
const languageSetting = kept<Language>("language");
const savedLanguage = (): Language => LANGUAGES.find(([id]) => id === languageSetting.get())?.[0] ?? "en-IN";
/** "Asha" for "Asha Demo". Empty without an account. */
const firstName = () => session.get<Login>("login")?.person?.name.trim().split(/\s+/)[0]?.slice(0, 30) ?? "";

const NOT_HEARD = "I didn’t hear anything. Check that your microphone is on, then tap it and speak.";

const Icon = ({ state }: { state: State }) => <svg viewBox="0 0 24 24" aria-hidden="true">{state === "speaking" ? <rect x="7" y="7" width="10" height="10" rx="2.5" fill="currentColor" />
  : <><rect x="8.75" y="2.5" width="6.5" height="11.5" rx="3.25" fill="currentColor" /><path d="M5.25 11.25a6.75 6.75 0 0 0 13.5 0M12 18v3.25M8.75 21.25h6.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></>}</svg>;
const Waves = () => <span className="waves" aria-hidden="true">{Array.from({ length: 21 }, (_, i) => <i key={i} />)}</span>;
const Gear = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="16" cy="7" r="2.6" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="8" cy="17" r="2.6" fill="none" stroke="currentColor" strokeWidth="2" /></svg>;

/** The floating Genie. It lives in the layout, so a talk goes on while pages change. It never makes a sound before someone calls or taps it. */
export function VoiceAgent() {
  const router = useRouter();
  const path = usePathname();
  const [state, setState] = useState<State>("hidden");
  const [words, setWords] = useState("");
  const [captions, setCaptions] = useState(false);
  /** No sound came out, so the words are shown instead. */
  const [mute, setMute] = useState(false);
  /** Someone said something in this talk, so silence only means that they are done. */
  const spoke = useRef(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [wakes, setWakes] = useState(false);
  const [settings, setSettings] = useState(false);
  const [language, setLanguage] = useState<Language>("en-IN");
  const tongue = useRef<Language>("en-IN");
  const greeted = useRef(false);
  /** Someone pressed stop: an answer that is still on its way stays silent. */
  const hushed = useRef(false);
  const orb = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  /** The talk that is going on. Aborting it silences everything that still runs. */
  const talk = useRef<AbortController | null>(null);
  const stopEar = useRef<() => void>(() => {});
  const where = useRef(path);
  where.current = path;

  const level = useCallback((value: number) => orb.current?.style.setProperty("--level", String(value)), []);

  const play = useCallback((url: string, signal: AbortSignal) => new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const audio = player.current ??= new Audio();
    const done = () => { audio.onended = audio.onerror = audio.onpause = null; resolve(); };
    signal.addEventListener("abort", () => { audio.pause(); done(); }, { once: true });
    audio.onended = audio.onerror = audio.onpause = done;
    audio.src = url;
    // A browser may refuse sound before the first click.
    audio.play().catch(() => { if (!signal.aborted) setMute(true); done(); });
  }), []);

  /** A short soft tone: "I am listening". Not a word. */
  const chime = useCallback(() => {
    try {
      const audio = new AudioContext();
      const volume = audio.createGain();
      volume.connect(audio.destination);
      volume.gain.setValueAtTime(0.0001, audio.currentTime);
      volume.gain.exponentialRampToValueAtTime(0.07, audio.currentTime + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.32);
      for (const [at, pitch] of [[0, 660], [0.09, 990]] as const) { const tone = audio.createOscillator(); tone.frequency.value = pitch; tone.connect(volume); tone.start(audio.currentTime + at); tone.stop(audio.currentTime + 0.34); }
      setTimeout(() => void audio.close(), 500);
    } catch { /* The glow says the same. */ }
  }, []);

  const wake = useRef<(command: string) => void>(() => {});
  const sleep = useCallback((after = false) => {
    talk.current?.abort();
    talk.current = null;
    level(0);
    stopEar.current();
    const waits = wakeSetting.get() === "on" && canWake();
    setWakes(waits);
    setState(waits ? "asleep" : "off");
    // Asked once, after the first talk, so that the first tap is heard at once.
    if (after && wakeSetting.get() === null && canWake()) setAsking(true);
    if (waits) stopEar.current = waitForName(tongue.current, {
      called: () => { chime(); setAsking(false); setWords(""); setProblem(null); setSettings(false); setState("listening"); },
      heard: (command) => wake.current(command),
      blocked: () => { wakeSetting.set("off"); setWakes(false); setState("off"); setProblem("The microphone is blocked. Allow it in your browser’s address bar, then tap me."); },
      deaf: () => setWakes(false),
    });
  }, [chime, level]);

  /** Reads a text aloud, in the voice that fits its letters. False when the session has ended. */
  const aloud = useCallback(async (text: string, signal: AbortSignal): Promise<boolean> => {
    const login = session.get<Login>("login");
    if (!login || signal.aborted) return true;
    const letters = languageOf(text);
    try {
      const url = URL.createObjectURL(await speak(login.token, text, letters === "en-IN" ? tongue.current : letters));
      await play(url, signal);
      URL.revokeObjectURL(url);
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) return false;
      if (!signal.aborted) { setMute(true); setProblem((error as Error).message); }
    }
    return true;
  }, [play]);
  /** These two use the browser's own voice, because ours needs a login. */
  const clip = useCallback(async (name: "login" | "unclear", signal: AbortSignal) => {
    setWords(PHRASES[tongue.current][name]);
    setState("speaking");
    if (!await browserVoice(PHRASES[tongue.current][name], tongue.current, signal) && !signal.aborted) { setMute(true); await new Promise((resolve) => setTimeout(resolve, 2_500)); }
  }, []);
  const change = useCallback((next: Language) => { tongue.current = next; languageSetting.set(next); setLanguage(next); }, []);

  /** Speaks, or goes to the login page. Returns whether the talk goes on. */
  const deliver = useCallback(async (reply: Reply, signal: AbortSignal): Promise<boolean> => {
    if (reply === "login") {
      session.set("login", null);
      // After the login, Genie answers the waiting wish, or says hello.
      session.set("aloud", tongue.current);
      bridge.page()?.expired();
      if (where.current !== "/order") router.push("/order");
      await clip("login", signal);
      return false;
    }
    // After a login or a page change this is the first thing someone hears, so it starts with their name.
    const name = greeted.current ? "" : firstName();
    greeted.current = true;
    const answer = (name && `${PHRASES[tongue.current].hi(name)} `) + ((reply !== "hello" && reply?.answer) || PHRASES[tongue.current].problem);
    setWords(answer);
    setState("speaking");
    if (!await aloud(answer, signal)) return deliver("login", signal);
    return !signal.aborted && reply !== null;
  }, [aloud, clip, router]);

  /** Listens for one sentence. Null: nobody spoke. */
  const listen = useCallback(async (signal: AbortSignal, again = true): Promise<string | "login" | null> => {
    // Genie's own last word must not be heard as an answer.
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (signal.aborted) return null;
    setState("listening");
    const login = session.get<Login>("login");
    if (!login) return canWake() ? dictate(tongue.current, signal, () => {}) : "login";
    try {
      const recording = await record(signal, level);
      if (!recording && !signal.aborted && !spoke.current) setProblem(NOT_HEARD);
      if (!recording || signal.aborted) return null;
      setState("thinking");
      return (await hear(login.token, recording, tongue.current)).text;
    } catch (error) {
      if (signal.aborted) return null;
      if (error instanceof RequestError) {
        if (error.status === 401) return "login";
        if (error.code === "nothing_heard" || error.code === "voice_not_understood") {
          if (!again) return null;
          await clip("unclear", signal);
          return listen(signal, false);
        }
        setProblem(error.message);
      } else setProblem((error as Error).name === "NotAllowedError" ? "The microphone is blocked. Allow it in your browser’s address bar, then tap me." : "I can’t find a microphone. You can still type to me on the order page.");
      return null;
    }
  }, [clip, level]);

  /** Speak, then listen, until the person says goodbye or says nothing. */
  const converse = useCallback(async (first: string, signal: AbortSignal, reply?: Reply) => {
    let words: string | null = first;
    let answer = reply;
    const phrases = () => PHRASES[tongue.current];
    // Whoever calls gets a greeting by name, but someone who already asked for something does not have to wait for it.
    let hello: Promise<unknown> | null = null;
    if ((reply === undefined || reply === "hello") && session.get("login")) {
      const name = firstName();
      if (words === "") {
        const text = greeted.current ? phrases().again(name) : phrases().hello(name);
        setWords(text);
        setState("speaking");
        // An ended session shows here, before anyone has spoken in vain.
        answer = await aloud(text, signal) ? undefined : "login";
      } else if (!greeted.current) hello = aloud(phrases().moment(name), signal);
      greeted.current = true;
    }
    while (!signal.aborted) {
      if (answer === undefined) {
        if (words === "") words = await listen(signal);
        if (signal.aborted) return;
        if (words === "login") answer = "login";
        else if (words === null || words === "" || isGoodbye(words)) break;
        else {
          spoke.current = true;
          const next = wantsLanguage(words);
          if (next) { change(next); answer = { answer: PHRASES[next].hello(firstName()) }; continue; }
          setState("thinking");
          const page = bridge.page();
          if (!page) {
            // The order page picks the wish up, after a login if need be, and answers later.
            session.set("wish", words);
            session.set("aloud", tongue.current);
            if (session.get("login")) { if (where.current !== "/order") router.push("/order"); return; }
            answer = "login";
          } else answer = await page.ask(words, tongue.current);
        }
      }
      if (signal.aborted) return;
      await hello;
      hello = null;
      if (!await deliver(answer ?? null, signal)) break;
      answer = undefined;
      words = "";
    }
    if (!signal.aborted) sleep(true);
  }, [aloud, change, deliver, listen, router, sleep]);

  const begin = useCallback((command: string, reply?: Reply) => {
    stopEar.current();
    talk.current?.abort();
    hushed.current = false;
    const mine = talk.current = new AbortController();
    setProblem(null);
    setMute(false);
    spoke.current = command !== "" || reply !== undefined;
    void converse(command, mine.signal, reply);
  }, [converse]);
  wake.current = (command) => { setState("listening"); begin(command); };

  useEffect(() => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices) return;
    let gone = false;
    tongue.current = savedLanguage();
    setLanguage(tongue.current);
    setCaptions(captionSetting.get() === "on");
    call<{ available: boolean }>("/voice", null).then(({ available }) => { if (available && !gone) sleep(); }).catch(() => {});
    return () => { gone = true; stopEar.current(); talk.current?.abort(); };
  }, [sleep]);
  useEffect(() => bridge.onLateReply((reply) => { if (!hushed.current) begin("", reply); }), [begin]);

  const tap = () => {
    setProblem(null);
    setSettings(false);
    if (state !== "off" && state !== "asleep") { hushed.current = true; return sleep(true); }
    setAsking(false);
    setWords("");
    chime();
    begin("");
  };
  const choose = (value: "on" | "off") => { wakeSetting.set(value); setWakes(value === "on"); setAsking(false); setProblem(null); sleep(); };
  const toggle = () => { wakeSetting.set(wakes ? "off" : "on"); sleep(); };
  // The ear waits in the chosen language, so it starts again.
  const pick = (next: Language) => { change(next); if (state === "asleep") sleep(); };
  const caption = () => { captionSetting.set(captions ? "off" : "on"); setCaptions(!captions); };
  const tongues = <div className="tongues" role="group" aria-label="Language">{LANGUAGES.map(([id, label]) => <button key={id} lang={id} aria-pressed={language === id} onClick={() => pick(id)}>{label}</button>)}</div>;

  // A message about a problem goes away by itself. It must not stay on top of the food.
  useEffect(() => {
    if (!problem || asking || !(state === "off" || state === "asleep")) return;
    const timer = setTimeout(() => setProblem(null), 9_000);
    return () => clearTimeout(timer);
  }, [problem, asking, state]);

  if (state === "hidden") return null;
  const awake = state === "listening" || state === "thinking" || state === "speaking";
  return (
    <div className={`agent is-${state}${awake ? " awake" : ""}`} ref={orb}>
      {asking && <section className="agent-card" role="dialog" aria-label="Turn on Hey Genie">
        <h2>Next time, just say “Hey Genie”?</h2>
        <p>I stay silent until you call. While I wait, your browser may send what the microphone hears to its maker, such as Google.</p>
        {problem && <p className="problem">{problem}</p>}
        <div><button className="yes" onClick={() => choose("on")}>Yes, wait for my call</button><button onClick={() => choose("off")}>No, only when I tap</button></div>
      </section>}
      {settings && !awake && !asking && <section className="agent-card" role="dialog" aria-label="Genie settings">
        <h2>Genie’s language</h2>
        {tongues}
        {canWake() && <><h2>Wait for “Hey Genie”</h2><div><button aria-pressed={wakes} className={wakes ? "yes" : ""} onClick={toggle}>{wakes ? "On. Tap to turn off" : "Off. Tap to turn on"}</button></div></>}
        <h2>Show what Genie says</h2><div><button aria-pressed={captions} onClick={caption}>{captions ? "On. Tap to turn off" : "Off. Tap to turn on"}</button></div>
        <p>Your voice is written down, and answers are spoken, by Sarvam AI. We do not keep recordings.</p>
      </section>}
      {!asking && !settings && (problem || (awake && (captions || mute) && words)) && <section className="agent-card" role="status">
        {problem && <p className="problem">{problem}</p>}
        {awake && (captions || mute) && words && <p><Bold text={words} /></p>}
      </section>}
      <button className="orb" onClick={tap} aria-label={awake ? "Stop Genie" : "Talk to Genie"} title={awake ? "Stop" : "Talk to Genie"}><Icon state={state} /></button>
      {awake && <Waves />}
      <p className="agent-label" aria-live="polite">{state === "asleep" && !wakes ? LABEL.off : LABEL[state]}</p>
      {!awake && !asking && <button className="gear" aria-expanded={settings} aria-label={settings ? "Close Genie settings" : "Genie settings"} title="Genie settings" onClick={() => setSettings(!settings)}><Gear /></button>}
    </div>
  );
}
