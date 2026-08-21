import { useEffect, useState } from "react";
import { ExternalLink, TriangleAlert, X } from "lucide-react";
import { fetchTeamDetails } from "../api";
import type { Team, TeamSummary } from "../types";
import Sprite from "./Sprite";

interface Props {
  team: TeamSummary;
  onClose: () => void;
}

function spreadText(evs: Record<string, number>, ivs: Record<string, number>) {
  const ev = Object.entries(evs)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${v} ${k}`);
  const iv = Object.entries(ivs)
    .filter(([, v]) => v < 31)
    .map(([k, v]) => `${v} ${k}`);
  return { ev: ev.join(" / ") || "—", iv: iv.join(" / ") || "31 all" };
}

export default function TeamDetailsModal({ team, onClose }: Props) {
  const [details, setDetails] = useState<Team | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchTeamDetails(team.url)
      .then(setDetails)
      .catch((e) => setError(String(e.message || e)));
  }, [team.url]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold">{team.name || "Team"}</h2>
            <p className="text-xs text-slate-400">
              {team.record} · {team.pokemon.length} mons ·{" "}
              <a href={team.url} target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">
                source paste{" "}
                <ExternalLink className="inline-block h-3 w-3 align-[-1px]" />
              </a>
            </p>
          </div>
          <button
            onClick={onClose}
            title="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <p className="mt-4 flex items-center gap-1.5 rounded-lg bg-red-950/50 p-3 text-sm text-red-300">
            <TriangleAlert className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}
        {!details && !error && <p className="mt-4 text-sm text-slate-400">Loading team…</p>}

        {details && (
          <div className="mt-4 space-y-3">
            {details.pokemon.map((p) => {
              const { ev, iv } = spreadText(p.evs, p.ivs);
              return (
                <div key={p.name + p.item} className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <div className="flex items-start gap-3">
                    <Sprite info={p} size={64} title={p.name} className="rounded-lg bg-slate-800" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{p.name}{p.gender === "female" ? " ♀" : p.gender === "male" ? " ♂" : ""}</span>
                        {p.item && <span className="text-xs text-slate-400">@{ p.item}</span>}
                        {p.ability && <span className="text-xs text-slate-500">· {p.ability}</span>}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        EVs: {ev} · IVs: {iv} · Nature: {p.nature}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {p.moves.map((m) => (
                          <span key={m} className="rounded bg-slate-800 px-1.5 py-0.5 text-xs">
                            {m}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}