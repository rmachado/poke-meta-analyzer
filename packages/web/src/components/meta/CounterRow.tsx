import { Check, Plus } from "lucide-react";
import type { CounterCandidate } from "../../types";
import Sprite from "../Sprite";
import {
  COUNTER_ROLE_CLASSES,
  COUNTER_ROLE_LABELS,
  formatKoBadge,
  speedRelationMeta,
  surviveMeta,
} from "./metaUtils";

interface CounterRowProps {
  counter: CounterCandidate;
  alreadyOnTeam: boolean;
  onAddToTeam: (counter: CounterCandidate) => void;
}

export default function CounterRow({
  counter,
  alreadyOnTeam,
  onAddToTeam,
}: CounterRowProps) {
  const ko = formatKoBadge(counter.bestAttack.koChance);
  const survive = surviveMeta(counter.surviveVerdict);
  const speed = speedRelationMeta(counter.speedNormal);
  const attackRange = `${counter.bestAttack.minPercent.toFixed(1)}–${counter.bestAttack.maxPercent.toFixed(1)}%`;
  const returnRange = `${counter.threatReturn.minPercent.toFixed(1)}–${counter.threatReturn.maxPercent.toFixed(1)}%`;

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800/90 bg-slate-950/80 px-3 py-2 text-xs">
      <div className="flex min-w-[170px] flex-1 items-center gap-2.5">
        <Sprite
          info={counter.pokemon}
          size={36}
          title={counter.pokemon.species}
          className="shrink-0 rounded-lg bg-slate-800/80"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate font-semibold text-slate-100">
              {counter.pokemon.species}
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {counter.usagePercent.toFixed(1)}%
            </span>
          </div>
          <div className="truncate text-[11px] text-slate-400">
            {[counter.pokemon.item || "No item", counter.pokemon.ability].filter(Boolean).join(" · ")}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[130px]">
          <div className="flex items-center gap-1.5">
            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${ko.className}`}>
              {ko.label}
            </span>
            <span className="font-mono text-slate-200">{attackRange}</span>
          </div>
          <div className="mt-0.5 truncate text-[10px] text-slate-500">
            {counter.bestAttack.move}
          </div>
        </div>

        <div className="min-w-[125px]">
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-block h-2 w-2 shrink-0 rounded-full ${survive.dotClass}`}
              title={survive.label}
            />
            <span className={`font-medium ${survive.textClass}`}>{survive.label}</span>
            <span className="font-mono text-slate-300">{returnRange}</span>
          </div>
          <div className="mt-0.5 truncate text-[10px] text-slate-500">
            vs {counter.threatReturn.move}
          </div>
        </div>

        <span
          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${speed.className}`}
        >
          {speed.label}
        </span>
      </div>

      {counter.roles.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {counter.roles.map((role) => (
            <span
              key={role}
              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${COUNTER_ROLE_CLASSES[role]}`}
            >
              {COUNTER_ROLE_LABELS[role]}
            </span>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => onAddToTeam(counter)}
        aria-label={`Add ${counter.pokemon.species} to team`}
        className={`ml-auto inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
          alreadyOnTeam
            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
            : "border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
        }`}
      >
        {alreadyOnTeam ? (
          <>
            <Check className="h-3 w-3" />
            On Team
          </>
        ) : (
          <>
            <Plus className="h-3 w-3" />
            Add to Team
          </>
        )}
      </button>
    </div>
  );
}
