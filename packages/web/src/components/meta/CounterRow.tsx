import { Check, Plus } from "lucide-react";
import type { CounterCandidate } from "../../types";
import ItemSprite from "../ItemSprite";
import Sprite from "../Sprite";
import { Button } from "../ui";
import {
  COUNTER_ROLE_CLASSES,
  COUNTER_ROLE_LABELS,
  formatKoBadge,
  formatUsageBadge,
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
    <div className="surface-inset flex flex-wrap items-center gap-3 px-3.5 py-2.5 text-xs transition-colors hover:border-slate-600/80">
      <div className="flex min-w-[180px] flex-1 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60">
          <Sprite info={counter.pokemon} size={36} title={counter.pokemon.species} />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-foreground">
              {counter.pokemon.species}
            </span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {formatUsageBadge(counter.usagePercent, counter.usageRank)}
            </span>
          </div>
          <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {counter.pokemon.item && <ItemSprite name={counter.pokemon.item} size={16} />}
            <span className="truncate">
              {[counter.pokemon.item || "No item", counter.pokemon.ability]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[138px]">
          <div className="flex items-center gap-1.5">
            <span
              className={`rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${ko.className}`}
            >
              {ko.label}
            </span>
            <span className="font-mono text-foreground tabular-nums">{attackRange}</span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {counter.bestAttack.move}
          </div>
        </div>

        <div className="min-w-[138px]">
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${survive.dotClass}`}
              title={survive.label}
            />
            <span className={`font-semibold ${survive.textClass}`}>{survive.label}</span>
            <span className="font-mono text-foreground/85 tabular-nums">{returnRange}</span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
            vs {counter.threatReturn.move}
          </div>
        </div>

        <span
          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${speed.className}`}
        >
          {speed.label}
        </span>
      </div>

      {counter.roles.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {counter.roles.map((role) => (
            <span
              key={role}
              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${COUNTER_ROLE_CLASSES[role]}`}
            >
              {COUNTER_ROLE_LABELS[role]}
            </span>
          ))}
        </div>
      )}

      <Button
        type="button"
        size="sm"
        variant={alreadyOnTeam ? "success-soft" : "primary-soft"}
        onClick={() => onAddToTeam(counter)}
        aria-label={`Add ${counter.pokemon.species} to team`}
        className="ml-auto font-semibold"
      >
        {alreadyOnTeam ? (
          <>
            <Check className="h-4 w-4" />
            On Team
          </>
        ) : (
          <>
            <Plus className="h-4 w-4" />
            Add to Team
          </>
        )}
      </Button>
    </div>
  );
}
