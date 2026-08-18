import { useEffect, useState } from "react";
import { fetchProviders } from "./api";
import TeamPicker from "./components/TeamPicker";
import BuildView from "./components/BuildView";
import ReportView from "./components/ReportView";
import type { BuildResult, TeamSummary } from "./types";

const SEL_KEY = "pma.selected_teams.v1";
const PASTE_KEY = "pma.pastes.v1";

export default function App() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [providers, setProviders] = useState<string[]>([]);
  const [selected, setSelected] = useState<TeamSummary[]>([]);
  const [pasted, setPasted] = useState<string[]>([]);
  const [result, setResult] = useState<BuildResult | null>(null);

  useEffect(() => {
    fetchProviders()
      .then((p) => setProviders(p.providers.map((x) => x.id)))
      .catch(() => {});
    try {
      const s = localStorage.getItem(SEL_KEY);
      if (s) setSelected(JSON.parse(s));
      const p = localStorage.getItem(PASTE_KEY);
      if (p) setPasted(JSON.parse(p));
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    localStorage.setItem(SEL_KEY, JSON.stringify(selected));
  }, [selected]);

  useEffect(() => {
    localStorage.setItem(PASTE_KEY, JSON.stringify(pasted));
  }, [pasted]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/60 px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold tracking-tight">Poke Meta Analyzer</h1>
          <p className="text-xs text-slate-400">
            Anti-meta VGC team building · Regulation M-B · {providers.join(", ") || "…"}
          </p>
        </div>
        <div className="flex gap-1 text-xs font-medium">
          {[["1", "Pick teams"], ["2", "Build"], ["3", "Report"]].map(([n, label]) => (
            <span
              key={n}
              className={`px-3 py-1.5 rounded-lg border ${
                step === Number(n)
                  ? "border-sky-500 bg-sky-500/10 text-sky-300"
                  : "border-slate-800 text-slate-500"
              }`}
            >
              {n} · {label}
            </span>
          ))}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-6">
        {step === 1 && (
          <TeamPicker
            selected={selected}
            pasted={pasted}
            onSelect={setSelected}
            onPasteChange={setPasted}
            onDone={(all) => {
              setSelected(all.teams);
              setPasted(all.pastes);
              setStep(2);
            }}
          />
        )}
        {step === 2 && (
          <BuildView
            teams={selected}
            pastes={pasted}
            onBack={() => setStep(1)}
            onResult={(res) => {
              setResult(res);
              setStep(3);
              window.scrollTo(0, 0);
            }}
          />
        )}
        {step === 3 && result && (
          <ReportView
            result={result}
            onBack={() => setStep(2)}
            onRestart={() => {
              setResult(null);
              setSelected([]);
              setPasted([]);
              localStorage.removeItem(SEL_KEY);
              localStorage.removeItem(PASTE_KEY);
              setStep(1);
            }}
          />
        )}
      </main>
    </div>
  );
}