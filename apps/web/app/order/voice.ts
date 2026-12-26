import { useCallback, useEffect, useRef, useState } from "react";
import { call, hear, speak } from "../api";

/** Sarvam takes 30 seconds. Stopping earlier leaves room for a slow start. */
const LONGEST_MS = 25_000;
const SHORTEST_MS = 400;
const FORMATS = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

type State = "off" | "ready" | "asking" | "listening" | "writing";

/** The microphone. It only fills the message box: the person reads the words, corrects them and presses Send. */
export function useVoice(token: string, onHeard: (text: string) => void) {
  const [state, setState] = useState<State>("off");
  const [problem, setProblem] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const language = useRef<string | null>(null);
  /** Set while the message in the box came from the microphone. Its answer is then read aloud. */
  const spoken = useRef(false);
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    if (typeof MediaRecorder !== "undefined" && navigator.mediaDevices) {
      call<{ available: boolean }>("/voice", token).then((v) => { if (v.available && !gone.current) setState("ready"); }).catch(() => {});
    }
    return () => { gone.current = true; recorder.current?.stream.getTracks().forEach((t) => t.stop()); player.current?.pause(); };
  }, [token]);

  const hush = useCallback(() => { player.current?.pause(); setSpeaking(false); }, []);

  const listen = async () => {
    hush();
    setProblem(null);
    setState("asking");
    // Browsers play sound only after a click. This click unlocks the player for the answer.
    player.current ??= new Audio();
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } }); } catch (error) {
      setState("ready");
      return setProblem((error as Error).name === "NotAllowedError" ? "The microphone is blocked. Allow it in your browser, or type your message." : "I can’t find a microphone. You can type your message.");
    }
    if (gone.current) return stream.getTracks().forEach((t) => t.stop());
    const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
    const active = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 });
    const parts: Blob[] = [];
    const began = Date.now();
    const timer = setTimeout(() => active.state === "recording" && active.stop(), LONGEST_MS);
    active.ondataavailable = (e) => { if (e.data.size > 0) parts.push(e.data); };
    active.onstop = async () => {
      clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      if (gone.current) return;
      if (Date.now() - began < SHORTEST_MS || parts.length === 0) { setState("ready"); return setProblem("That was too short. Press once, speak, then press again."); }
      setState("writing");
      try {
        const heard = await hear(token, new Blob(parts, { type: active.mimeType || mimeType }));
        if (gone.current) return;
        language.current = heard.language;
        spoken.current = true;
        onHeard(heard.text);
      } catch (error) { if (!gone.current) setProblem((error as Error).message); }
      if (!gone.current) setState("ready");
    };
    recorder.current = active;
    active.start();
    setState("listening");
  };

  /** Reads an answer aloud. The screen already shows it, so a failure is no reason to alarm anyone. */
  const say = useCallback(async (text: string) => {
    if (!player.current) return;
    try {
      const url = URL.createObjectURL(await speak(token, text, language.current));
      const audio = player.current;
      audio.onended = audio.onpause = () => { setSpeaking(false); URL.revokeObjectURL(url); };
      audio.src = url;
      await audio.play();
      setSpeaking(true);
    } catch { setSpeaking(false); }
  }, [token]);

  return { state, problem, speaking, spoken, listen, stop: () => recorder.current?.state === "recording" && recorder.current.stop(), say, hush, clear: () => setProblem(null) };
}
export type Voice = ReturnType<typeof useVoice>;
