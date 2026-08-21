import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { ProposedTeam, RefineMessage } from "../types";
import Sprite from "./Sprite";

interface Props {
  team: ProposedTeam;
  messages: RefineMessage[];
  version: number;
  sending: boolean;
  onClose: () => void;
  onSend: (message: string) => void;
}

export default function RefineChatModal({ team, messages, version, sending, onClose, onSend }: Props) {
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !sending && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose, sending]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  function submit() {
    const text = input.trim();
    if (!text || sending) return;
    setInput("");
    onSend(text);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={() => !sending && onClose()}
    >
      <div
        className="flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
          <div>
            <h2 className="font-bold">Refine · {team.title}</h2>
            <p className="text-xs text-slate-400">
              Chat to adjust the team · v{version}
            </p>
          </div>
          <button
            onClick={() => !sending && onClose()}
            title="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-rows-2 divide-y divide-slate-800 lg:grid-cols-2 lg:grid-rows-1 lg:divide-x lg:divide-y-0">
          {/* current team version */}
          <div className="flex min-h-0 flex-col overflow-y-auto p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs uppercase tracking-wide text-slate-500">
                Current version
              </h3>
              <span className="text-[11px] text-slate-600">v{version}</span>
            </div>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {team.team.pokemon.map((p) => (
                <span
                  key={p.name + p.item}
                  title={p.item ? `${p.name} @ ${p.item}` : p.name}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-800 py-0.5 pl-1 pr-2 text-xs"
                >
                  <Sprite info={p} size={18} />
                  {p.name}{p.gender === "female" ? " ♀" : p.gender === "male" ? " ♂" : ""}
                </span>
              ))}
            </div>
            <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-300">
              {team.pokepaste}
            </pre>
          </div>

          {/* chat */}
          <div className="flex min-h-0 flex-col">
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.length === 0 && (
                <div className="rounded-xl bg-slate-800/60 px-3 py-2 text-sm text-slate-300">
                  Ask me to change the team — e.g. “Milotic is weak to Grass,
                  swap it for a Rock-slide sweeper.”
                </div>
              )}
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[80%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm ${
                      m.role === "user"
                        ? "bg-sky-600 text-white"
                        : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {sending && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-2 rounded-xl bg-slate-800 px-3 py-2 text-sm text-slate-400">
                    <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                    Refining…
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </div>
            <div className="border-t border-slate-800 p-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
                className="flex gap-2"
              >
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Describe the change…"
                  disabled={sending}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold hover:bg-sky-500 disabled:opacity-50"
                >
                  Send
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}