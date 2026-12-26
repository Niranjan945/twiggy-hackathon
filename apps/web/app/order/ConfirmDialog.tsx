import { useEffect, useRef } from "react";

export type Question = { title: string; text: string; yes: string; no: string; act: () => void };

/** One question at a time, on top of everything. Escape means no. */
export function ConfirmDialog({ question, onClose }: { question: Question; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); return () => d?.close(); }, []);
  return (
    <dialog ref={dialog} aria-labelledby="ask" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <h2 id="ask">{question.title}</h2><p>{question.text}</p>
      <button className="button go" onClick={() => { onClose(); question.act(); }}>{question.yes}</button>
      <button className="button quiet" autoFocus onClick={onClose}>{question.no}</button>
    </dialog>
  );
}
