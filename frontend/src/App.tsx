import { useCallback, useEffect, useState } from "react";
import { build, fetchProviders } from "./api";
import { configRegulationName, loadConfig } from "./config";
import TeamPicker from "./components/TeamPicker";
import BuildView from "./components/BuildView";
import ReportView from "./components/ReportView";
import type { AnalyzeRequest, BuildRequest, BuildResult, TeamSummary } from "./types";

const SEL_KEY = "pma.selected_teams.v1";
const PASTE_KEY = "pma.pastes.v1";

// Unpack a progress payload into a plain display string.
// The backend may send either a plain string ("Building teams…") or (older)
// a JSON-encoded {"message": "..."} string. Also strip non-ASCII punctuation
// so a terminal/UI doesn't show raw \u escapes.
function asLogMessage(data: string | { message?: string }): string {
  let raw: string;
  if (typeof data === "string") {
    raw = data;
  } else {
    raw = data?.message ?? JSON.stringify(data);
  }
  // if it's a JSON object string, unwrap the "message" field
  if (raw.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.message === "string") raw = parsed.message;
    } catch {
      /* not JSON, keep raw */
    }
  }
  return raw.replace(/[\u2026\u2014\u2013\u2019\u2018\u201c\u201d]/g, (ch) => {
    switch (ch) {
      case "\u2026": return "...";
      case "\u2014": case "\u2013": return "-";
      case "\u2019": case "\u2018": return "'";
      case "\u201c": case "\u201d": return '"';
      default: return ch;
    }
  });
}

export default function App() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [providers, setProviders] = useState<string[]>([]);
  const [selected, setSelected] = useState<TeamSummary[]>([]);
  const [pasted, setPasted] = useState<string[]>([]);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [building, setBuilding] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [buildError, setBuildError] = useState("");

  useEffect(() => {
    loadConfig();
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

  const runBuild = useCallback(async (analyzeReq: AnalyzeRequest, buildReq: BuildRequest) => {
    setResult(null);
    setLog([]);
    setBuildError("");
    setBuilding(true);
    try {
      await build({ analyze: analyzeReq, build: buildReq }, (e) => {
        if (e.event === "progress") {
          setLog((l) => [...l, asLogMessage(e.data as string | { message?: string })]);
        } else if (e.event === "analysis") {
          // paints the report the moment threats + counter matrix are ready
          setResult({
            report_id: "",
            regulation_id: analyzeReq.regulation_id,
            threat_model: e.data.threat_model,
            counter_matrix: e.data.counter_matrix,
            teams: [],
            markdown: "",
          });
          setLog((l) => [...l, "Analysis complete - building teams..."]);
          setStep(3);
          window.scrollTo(0, 0);
        } else if (e.event === "team") {
          // stream each team into the report the moment it's validated
          setResult((prev) => {
            if (!prev) return prev;
            if (prev.teams.some((t) => t.title === e.data.title)) return prev;
            return { ...prev, teams: [...prev.teams, e.data] };
          });
        } else if (e.event === "result") {
          setResult(e.data);
          setLog((l) => [...l, "Done"]);
        } else if (e.event === "error") {
          setBuildError(e.data);
          setLog((l) => [...l, "Error: " + e.data]);
        }
      });
    } catch (err: any) {
      setBuildError(String(err.message || err));
      setLog((l) => [...l, "Error: " + String(err.message || err)]);
    } finally {
      setBuilding(false);
    }
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/60 px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold tracking-tight">Poke Meta Analyzer</h1>
          <p className="text-xs text-slate-400">
            Anti-meta VGC team building · {configRegulationName()} · {providers.join(", ") || "…"}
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
            error={buildError}
            onBack={() => setStep(1)}
            onBuildStart={runBuild}
          />
        )}
        {step === 3 && result && (
          <ReportView
            result={result}
            building={building}
            log={log}
            error={buildError}
            onBack={() => setStep(2)}
            onRestart={() => {
              setResult(null);
              setBuilding(false);
              setSelected([]);
              setPasted([]);
              setLog([]);
              setBuildError("");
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