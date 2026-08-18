import { useState } from "react";
import { build } from "../api";
import type { BuildResult, TeamSummary } from "../types";

interface Props {
  teams: TeamSummary[];
  pastes: string[];
  onBack: () => void;
  onResult: (r: BuildResult) => void;
}

export default function BuildView({ teams, pastes, onBack, onResult }: Props) {
  const [numTeams, setNumTeams] = useState(5);
  const [targets, setTargets] = useState("");
  const [instructions, setInstructions] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<string[]>([]);
  const [error, setError] = useState("");

  async function run() {
    setRunning(true);
    setError("");
    setProgress(["Analyzing selected teams…"]);
    const analyze = {
      regulation_id: "m-b",
      date_range: "2026-07-21 to 2026-08-18",
      team_urls: teams.length > 0 ? teams.map((t) => t.url) : [] as string[],
      pastes: pastes as string[],
      provider: "labmaus",
      num_teams: 24,
      top_threats: 15,
    };
    const buildReq = {
      regulation_id: "m-b",
      builder_id: "llm",
      num_teams: numTeams,
      targets: targets.split(",").map((s) => s.trim()).filter(Boolean),
      extra_instructions: instructions,
    };
    try {
      await build({ analyze, build: buildReq }, (e) => {
        if (e.event === "progress") {
          const msg = typeof e.data === "string" ? e.data : e.data.message ?? JSON.stringify(e.data);
          setProgress((p) => [...p, msg]);
        } else if (e.event === "error") {
          setError(e.data);
          setProgress((p) => [...p, "⚠️ " + e.data]);
        } else if (e.event === "result") {
          setProgress((p) => [...p, "Done ✓"]);
          onResult(e.data);
        }
      });
    } catch (e: any) {
      setError(String(e.message || e));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4">
        <h2 className="text-base font-semibold">Build anti-meta teams</h2>

        <label className="block">
          <span className="text-xs text-slate-400">Number of teams</span>
          <input
            type="number"
            min={1}
            max={10}
            className="mt-1 block w-24 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
            value={numTeams}
            onChange={(e) => setNumTeams(Number(e.target.value))}
          />
        </label>

        <label className="block">
          <span className="text-xs text-slate-400">Preferred playstyles (comma separated, optional)</span>
          <input
            className="mt-1 block w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
            placeholder="trick room, rain, sand, screens"
            value={targets}
            onChange={(e) => setTargets(e.target.value)}
          />
        </label>

        <label className="block">
          <span className="text-xs text-slate-400">Extra instructions (optional)</span>
          <input
            className="mt-1 block w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
            placeholder="avoid fire-types, one team must beat the #1 archetype"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
        </label>

        <div className="flex items-center gap-3">
          <button
            onClick={run}
            disabled={running}
            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-5 py-2 text-sm font-semibold"
          >
            {running ? "Building…" : "Generate teams"}
          </button>
          <button onClick={onBack} className="text-sm text-slate-400 hover:text-slate-200">
            ← back
          </button>
        </div>
      </div>

      {progress.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 font-mono text-xs space-y-1">
          {progress.map((p, i) => (
            <div key={i} className="text-slate-300">{p}</div>
          ))}
        </div>
      )}
      {error && <p className="text-red-400 text-sm">⚠️ {error}</p>}
    </div>
  );
}