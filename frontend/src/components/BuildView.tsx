import { useState } from "react";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { configRegulationId } from "../config";
import type { AnalyzeRequest, BuildRequest, TeamSummary } from "../types";

interface Props {
  teams: TeamSummary[];
  pastes: string[];
  error: string;
  onBack: () => void;
  onBuildStart: (analyze: AnalyzeRequest, build: BuildRequest) => void;
}

export default function BuildView({ teams, pastes, error, onBack, onBuildStart }: Props) {
  const [numTeams, setNumTeams] = useState(5);
  const [numThreats, setNumThreats] = useState(20);
  const [targets, setTargets] = useState("");
  const [instructions, setInstructions] = useState("");
  const [running, setRunning] = useState(false);

  async function run() {
    setRunning(true);
    const analyze: AnalyzeRequest = {
      regulation_id: configRegulationId(),
      date_range: "2026-07-21 to 2026-08-18",
      team_urls: teams.length > 0 ? teams.map((t) => t.url) : [],
      pastes,
      provider: "labmaus",
      num_teams: 24,
      top_threats: numThreats,
    };
    const buildReq: BuildRequest = {
      regulation_id: configRegulationId(),
      builder_id: "llm",
      num_teams: numTeams,
      targets: targets.split(",").map((s) => s.trim()).filter(Boolean),
      extra_instructions: instructions,
    };
    onBuildStart(analyze, buildReq);
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4">
        <h2 className="text-base font-semibold">Build anti-meta teams</h2>

        <div className="flex flex-wrap gap-4">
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
            <span className="text-xs text-slate-400">Number of threats (analysis)</span>
            <input
              type="number"
              min={3}
              max={30}
              className="mt-1 block w-24 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
              value={numThreats}
              onChange={(e) => setNumThreats(Number(e.target.value))}
            />
            <span className="text-[11px] text-slate-500">top threats used for the counter matrix</span>
          </label>
        </div>

        <label className="block">
          <span className="text-xs text-slate-400">Preferred playstyles (comma separated, optional)</span>
          <input
            className="mt-1 block w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
            placeholder="trick room, rain, sand, screens"
            value={targets}
            onChange={(e) => setTargets(e.target.value)}
          />
          <span className="text-[11px] text-slate-500">each is mechanically verified in the generated teams</span>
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
            {running ? "Analyzing…" : "Generate teams"}
          </button>
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200"
          >
            <ArrowLeft className="h-4 w-4" />
            back
          </button>
        </div>
      </div>

      {error && (
        <p className="flex items-center gap-1.5 text-sm text-red-400">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}