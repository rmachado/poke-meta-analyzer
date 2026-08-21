import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ArrowLeft, Check, MessageSquare, RotateCcw, TriangleAlert } from "lucide-react";
import { refineChat } from "../api";
import type { BuildResult, ProposedTeam, RefineMessage } from "../types";
import Sprite from "./Sprite";
import RefineChatModal from "./RefineChatModal";

interface Props {
  result: BuildResult;
  building?: boolean;
  log?: string[];
  error?: string;
  onBack: () => void;
  onRestart: () => void;
}

// one refining-chat session per team index; survives modal close/reopen
interface ChatSession {
  team: ProposedTeam;
  messages: RefineMessage[];
  version: number;
}

function verdictColor(v: string) {
  if (v === "favored") return "text-emerald-400";
  if (v === "unfavored") return "text-red-400";
  return "text-slate-400";
}

function koColor(v: string) {
  if (v === "OHKO") return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
  if (v === "2HKO") return "bg-lime-500/10 text-lime-300 border-lime-500/30";
  return "bg-sky-500/10 text-sky-300 border-sky-500/30";
}

function surviveColor(v: string) {
  if (v === "always") return "bg-emerald-500";
  if (v === "never") return "bg-red-500";
  return "bg-amber-500";
}

export default function ReportView({ result, building, log, error, onBack, onRestart }: Props) {
  const [copied, setCopied] = useState<Record<string, boolean>>({});
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [teams, setTeams] = useState<ProposedTeam[]>(result.teams);
  // chat sessions keyed by team index — persists across modal open/close
  const [sessions, setSessions] = useState<Record<number, ChatSession>>({});
  const [refining, setRefining] = useState<number | null>(null);
  const [refineSending, setRefineSending] = useState(false);

  // keep the local team list in sync when the build streams more teams in
  useEffect(() => {
    setTeams(result.teams);
  }, [result.teams]);

  function copy(team: ProposedTeam) {
    navigator.clipboard.writeText(team.pokepaste);
    setCopied((c) => ({ ...c, [team.title]: true }));
    setTimeout(() => setCopied((c) => ({ ...c, [team.title]: false })), 1500);
  }

  function openRefine(index: number) {
    if (!sessions[index]) {
      setSessions((s) => ({
        ...s,
        [index]: { team: teams[index], messages: [], version: 1 },
      }));
    }
    setRefining(index);
  }

  // one turn of the refining chat; the returned team overrides the previous
  // version both in the chat session and in the report card
  const sendRefine = useCallback(
    async (text: string) => {
      if (refining === null || refineSending) return;
      const index = refining;
      const session = sessions[index];
      if (!session) return;
      const history = session.messages;
      const userMsg: RefineMessage = { role: "user", content: text };
      setSessions((s) => ({
        ...s,
        [index]: { ...session, messages: [...history, userMsg] },
      }));
      setRefineSending(true);
      try {
        const res = await refineChat({
          regulation_id: result.regulation_id,
          team: session.team,
          messages: history,
          message: text,
        });
        setSessions((s) => ({
          ...s,
          [index]: {
            team: res.team,
            messages: [...history, userMsg, { role: "assistant", content: res.reply }],
            version: (s[index]?.version ?? 1) + 1,
          },
        }));
        setTeams((ts) => ts.map((t, i) => (i === index ? res.team : t)));
      } catch (e: any) {
        const msg = String(e?.message || e);
        setSessions((s) => ({
          ...s,
          [index]: {
            ...s[index],
            messages: [...history, userMsg, { role: "assistant", content: "Error: " + msg }],
          },
        }));
      } finally {
        setRefineSending(false);
      }
    },
    [refining, refineSending, sessions, result.regulation_id]
  );

  function downloadMarkdown() {
    const blob = new Blob([result.markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `anti-meta-report-${result.regulation_id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">Report · {result.regulation_id.toUpperCase()}</h2>
        <div className="flex gap-2">
          <button onClick={downloadMarkdown} className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-sm font-semibold">
            Download .md
          </button>
          <button onClick={() => setShowMarkdown((v) => !v)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm">
            {showMarkdown ? "Hide" : "Raw"} markdown
          </button>
          <button onClick={onBack} className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-slate-200">
            <ArrowLeft className="h-4 w-4" /> rebuild
          </button>
          <button onClick={onRestart} className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-slate-200">
            <RotateCcw className="h-4 w-4" /> restart
          </button>
        </div>
      </div>

      {showMarkdown && (
        <pre className="rounded-xl bg-slate-900 border border-slate-800 p-4 text-xs font-mono overflow-auto max-h-96 whitespace-pre-wrap">
          {result.markdown}
        </pre>
      )}

      <Section title={`Metagame snapshot (${result.threat_model.threats.length} threats)`}>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
          {result.threat_model.threats.map((t) => {
            const s = t.set_frequency.pokemon;
            return (
              <div key={s.name} className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs">
                <div className="font-semibold flex items-center gap-1.5">
                  <Sprite info={s} size={28} title={`${s.name} · ${s.item}`} />
                  <span className="truncate">{s.name}</span>
                  <span className="text-slate-500 ml-auto shrink-0">×{t.teams_used_on}</span>
                </div>
                <div className="text-slate-400 mt-1 truncate">{s.item} / {s.ability}</div>
                <div className="text-slate-500 truncate">{s.moves.join(", ")}</div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Counter matrix">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {result.counter_matrix.entries.map((e) => {
            const threat = result.threat_model.threats.find(
              (t) => t.set_frequency.pokemon.name === e.threat_name
            );
            return (
              <div key={e.threat_name} className="rounded-xl bg-slate-900 border border-slate-800 p-3 flex flex-col">
                <div className="flex items-center gap-2 mb-2">
                  <Sprite info={threat?.set_frequency.pokemon ?? {}} size={30} title={e.threat_name} className="rounded-md bg-slate-800" />
                  <h4 className="font-semibold text-sm truncate">
                    vs {e.threat_name}
                    {threat && <span className="text-slate-500 font-normal"> ×{threat.teams_used_on}</span>}
                  </h4>
                </div>
                <ul className="space-y-1.5 flex-1">
                  {e.counters.slice(0, 5).map((c, i) => (
                    <li key={i} className="rounded-lg bg-slate-950/70 border border-slate-800/70 px-2 py-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-100 text-xs">{c.pokemon}</span>
                        <span className={`shrink-0 rounded-full border px-1.5 py-px text-[10px] font-semibold ${koColor(c.ko_after)}`}>
                          {c.ko_after}
                        </span>
                      </div>
                      {c.roles.length > 0 && (
                        <div className="text-[11px] text-slate-400 mt-0.5">{c.roles.join(" · ")}</div>
                      )}
                      <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{c.reasoning}</div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span className={`inline-block h-1.5 w-1.5 rounded-full ${surviveColor(c.survives)}`} />
                        <span className="capitalize">{c.survives}</span>
                        <span className="text-slate-600">· {c.calc_note}</span>
                      </div>
                    </li>
                  ))}
                  {e.counters.length === 0 && (
                    <li className="text-xs text-slate-500">no deterministic counter found in pool</li>
                  )}
                </ul>
              </div>
            );
          })}
        </div>
      </Section>

      <div className="space-y-8">
        {building && <BuildingNotice log={log ?? []} error={error} />}
        {teams.map((team, idx) => (
          <TeamCard
            key={idx}
            team={team}
            index={idx + 1}
            copied={!!copied[team.title]}
            onCopy={() => copy(team)}
            onRefine={() => openRefine(idx)}
          />
        ))}
      </div>

      {refining !== null && sessions[refining] && (
        <RefineChatModal
          team={sessions[refining].team}
          messages={sessions[refining].messages}
          version={sessions[refining].version}
          sending={refineSending}
          onClose={() => setRefining(null)}
          onSend={sendRefine}
        />
      )}
    </div>
  );
}

function BuildingNotice({ log, error }: { log: string[]; error?: string }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
      <div className="flex items-center gap-3">
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
        <h3 className="font-semibold">Building anti-meta teams…</h3>
      </div>
      {log.length > 0 && (
        <pre className="rounded-xl bg-slate-950 border border-slate-800 p-3 font-mono text-xs text-slate-300 whitespace-pre-wrap max-h-48 overflow-auto">
          {log.join("\n")}
        </pre>
      )}
      {error && (
        <p className="flex items-center gap-1.5 text-sm text-red-400">
          <TriangleAlert className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold text-slate-200">{title}</h3>
      {children}
    </section>
  );
}

function TeamCard({ team, index, copied, onCopy, onRefine }: { team: ProposedTeam; index: number; copied: boolean; onCopy: () => void; onRefine: () => void }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800">
        <div className="flex items-center gap-4">
          <div className="flex items-center">
            {team.team.pokemon.map((p) => (
              <Sprite
                key={p.name}
                info={p}
                size={44}
                title={p.item ? `${p.name} · ${p.item}` : p.name}
                className="-ml-1 first:ml-0 rounded-full bg-slate-800 p-0.5 ring-1 ring-slate-700"
              />
            ))}
          </div>
          <div>
            <h3 className="font-bold">{index}. {team.title}</h3>
            <span className="text-xs text-slate-400">{team.archetype_label}</span>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={onRefine}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-700 hover:bg-sky-700/20 px-3 py-1.5 text-xs font-semibold"
            title="Chat with the model to refine this team"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Refine
          </button>
          <button
            onClick={onCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Copied
              </>
            ) : (
              "Copy pokepaste"
            )}
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-0 divide-x divide-slate-800">
        <div className="p-4">
          <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-200">
            {team.pokepaste}
          </pre>
        </div>
        <div className="p-4 space-y-4 text-sm">
          {team.how_to_pilot && (
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">How to pilot</div>
              <p className="text-slate-300">{team.how_to_pilot}</p>
            </div>
          )}
          {team.suggested_leads.length > 0 && (
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">Suggested leads</div>
              <div className="flex flex-wrap gap-1.5">
                {team.suggested_leads.map((lead, i) => (
                  <span key={i} className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs">
                    {lead.join(" + ")}
                  </span>
                ))}
              </div>
            </div>
          )}
          {team.key_interactions.length > 0 && (
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">Key interactions</div>
              <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                {team.key_interactions.map((k, i) => <li key={i}>{k}</li>)}
              </ul>
            </div>
          )}
          {team.good_against.length > 0 && (
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">Matchups</div>
              <ul className="space-y-1.5">
                {team.good_against.map((m, i) => (
                  <li key={i} className="border border-slate-800 rounded-lg px-3 py-2 bg-slate-950/40">
                    <span className={`font-semibold ${verdictColor(m.verdict)}`}>
                      {m.verdict.toUpperCase()}
                    </span>{" "}
                    <span className="text-slate-200 font-medium">{m.archetype}</span>
                    <div className="text-xs text-slate-400 mt-0.5">{m.reasoning}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {team.weaknesses.length > 0 && (
            <div>
              <div className="text-xs uppercase tracking-wide text-red-400/80 mb-1">Weaknesses</div>
              <ul className="list-disc list-inside text-red-300/80 space-y-0.5">
                {team.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}