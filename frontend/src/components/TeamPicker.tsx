import { useState } from "react";
import { fetchTopTeams } from "../api";
import { configRegulationId } from "../config";
import type { TeamSummary } from "../types";
import Sprite from "./Sprite";
import TeamDetailsModal from "./TeamDetailsModal";

interface Props {
  selected: TeamSummary[];
  pasted: string[];
  onSelect: (t: TeamSummary[]) => void;
  onPasteChange: (s: string[]) => void;
  onDone: (all: { teams: TeamSummary[]; pastes: string[] }) => void;
}

const TODAY = new Date().toISOString().slice(0, 10);
const START = new Date(Date.now() - 28 * 86400000).toISOString().slice(0, 10);
const DEFAULT_RANGE = `${START} to ${TODAY}`;

export default function TeamPicker({ selected, pasted, onSelect, onPasteChange, onDone }: Props) {
  const [provider, setProvider] = useState("labmaus");
  const [range, setRange] = useState(DEFAULT_RANGE);
  const [numTeams, setNumTeams] = useState(24);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detailTeam, setDetailTeam] = useState<TeamSummary | null>(null);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const t = await fetchTopTeams({
        regulation_id: configRegulationId(),
        date_range: range,
        team_urls: [],
        provider,
        num_teams: numTeams,
        top_threats: 15,
      });
      setTeams(t);
    } catch (e: any) {
      setError(String(e.message || e));
    } finally {
      setLoading(false);
    }
  }

  function toggle(team: TeamSummary) {
    const key = team.url;
    if (selected.some((s) => s.url === key)) {
      onSelect(selected.filter((s) => s.url !== key));
    } else {
      onSelect([...selected, team]);
    }
  }

  function tooltip(p: TeamSummary["pokemon"][number]) {
    return p.item ? `${p.name} · ${p.item}` : p.name;
  }

  function hostOf(url: string) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return url;
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs text-slate-400">Provider</span>
          <select
            className="mt-1 block w-48 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          >
            <option value="labmaus">LabMaus (top teams)</option>
            <option value="pokepaste">My own pokepastes</option>
          </select>
        </label>
        {provider === "labmaus" && (
          <>
            <label className="block">
              <span className="text-xs text-slate-400">Date range</span>
              <input
                className="mt-1 block w-64 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono"
                value={range}
                onChange={(e) => setRange(e.target.value)}
                placeholder="YYYY-MM-DD to YYYY-MM-DD"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-400"># teams</span>
              <input
                type="number"
                min={6}
                max={60}
                className="mt-1 block w-24 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm"
                value={numTeams}
                onChange={(e) => setNumTeams(Number(e.target.value))}
              />
            </label>
            <button
              onClick={load}
              disabled={loading}
              className="rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 px-4 py-2 text-sm font-semibold"
            >
              {loading ? "Loading…" : "Load top teams"}
            </button>
          </>
        )}
      </div>

      {error && <p className="text-red-400 text-sm">{error}</p>}

      {provider === "pokepaste" && (
        <PasteArea pasted={pasted} onChange={onPasteChange} />
      )}

      {provider === "labmaus" && teams.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {teams.map((t, i) => {
            const active = selected.some((s) => s.url === t.url);
            return (
              <div
                key={t.url}
                role="button"
                tabIndex={0}
                onClick={() => toggle(t)}
                onKeyDown={(e) => e.key === "Enter" && toggle(t)}
                className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                  active
                    ? "border-sky-500 bg-sky-500/10"
                    : "border-slate-800 bg-slate-900 hover:border-slate-600"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-sm font-semibold truncate block">{t.name || `Team ${i + 1}`}</span>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {t.record} · {t.pokemon.length} mons
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {t.placement === 1 && <span className="text-xs text-amber-400">🏆</span>}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailTeam(t);
                      }}
                      title="View team details"
                      className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    </button>
                  </div>
                </div>
                <div className="mt-2 flex gap-1.5">
                  {t.pokemon.slice(0, 6).map((p) => (
                    <Sprite
                      key={p.name}
                      info={p}
                      size={40}
                      title={tooltip(p)}
                      className="rounded-lg bg-slate-800"
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selected.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Selected teams <span className="text-slate-500">({selected.length})</span>
            </h2>
            <button
              onClick={() => onSelect([])}
              className="text-xs text-slate-400 hover:text-red-400"
            >
              Clear all
            </button>
          </div>
          <div className="space-y-2">
            {selected.map((t) => (
              <div
                key={t.url}
                className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2"
              >
                <div className="flex items-center">
                  {t.pokemon.slice(0, 6).map((p) => (
                    <Sprite
                      key={t.url + p.name}
                      info={p}
                      size={30}
                      title={tooltip(p)}
                      className="-ml-1 first:ml-0 rounded-full bg-slate-800/80 ring-1 ring-slate-700"
                    />
                  ))}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold truncate">{t.name || "Team"}</div>
                  <div className="text-xs text-slate-400 truncate">
                    {t.record} · via {hostOf(t.url)}
                  </div>
                </div>
                <button
                  onClick={() => toggle(t)}
                  title="Remove"
                  className="px-1 text-lg leading-none text-slate-500 hover:text-red-400"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="sticky bottom-4 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/90 backdrop-blur px-4 py-3">
        <span className="text-sm text-slate-300">
          {provider === "labmaus"
            ? `${selected.length} teams selected`
            : `${pasted.length} pokepastes entered`}
        </span>
        <button
          disabled={
            (provider === "labmaus" && selected.length === 0) ||
            (provider === "pokepaste" && pasted.length === 0)
          }
          onClick={() => onDone({ teams: selected, pastes: pasted })}
          className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-5 py-2 text-sm font-semibold"
        >
          Build anti-meta teams →
        </button>
      </div>

      {detailTeam && <TeamDetailsModal team={detailTeam} onClose={() => setDetailTeam(null)} />}
    </div>
  );
}

function PasteArea({ pasted, onChange }: { pasted: string[]; onChange: (s: string[]) => void }) {
  const [text, setText] = useState(() =>
    pasted.length ? pasted.join("\n\n---\n\n") : ""
  );
  function importPastes() {
    const blocks = text.split(/^\s*---+\s*$/m)
      .map((b) => b.trim())
      .filter(Boolean);
    onChange(blocks);
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-400">
        Paste one or more pokepastes below (separate each with a line of <code className="text-slate-200">---</code>).
      </p>
      <textarea
        className="w-full h-72 rounded-xl bg-slate-900 border border-slate-700 p-3 font-mono text-xs"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"Garchomp @ Life Orb\nAbility: Rough Skin\nLevel: 50\n- Earthquake\n- Dragon Claw\n- Rock Slide\n- Protect\n\n---\n\n..."}
      />
      <div className="flex gap-2">
        <button onClick={importPastes} className="rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-semibold">
          Import {text.split(/^\s*---+\s*$/m).filter((b) => b.trim()).length > 0 ? text.split(/^\s*---+\s*$/m).filter((b) => b.trim()).length : 0} pastes
        </button>
        {pasted.length > 0 && (
          <span className="text-xs text-slate-400 self-center">{pasted.length} loaded</span>
        )}
      </div>
    </div>
  );
}