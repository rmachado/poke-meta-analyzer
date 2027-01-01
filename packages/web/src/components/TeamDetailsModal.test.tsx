// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Team } from "../types";
import TeamDetailsModal from "./TeamDetailsModal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SAMPLE_INLINE_TEAM: Team = {
  id: "pikalytics:12345678",
  name: "Pikalytics Sample",
  regulationId: "m-d",
  sourceProvider: "pikalytics",
  sourceUrl: "https://pokepast.es/example123",
  record: "1800+",
  pokemon: [
    {
      species: "Garchomp",
      speciesId: "garchomp",
      dexNum: 445,
      item: "Life Orb",
      ability: "Rough Skin",
      level: 50,
      nature: "Jolly",
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
      moves: ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"],
      isMega: false,
      types: ["Dragon", "Ground"],
    },
    {
      species: "Porygon2",
      speciesId: "porygon2",
      dexNum: 233,
      item: "Eviolite",
      ability: "Download",
      level: 50,
      nature: "Quiet",
      sps: { hp: 32, atk: 0, def: 18, spa: 16, spd: 0, spe: 0 },
      ivs: { atk: 0, spe: 0 },
      moves: ["Trick Room", "Ice Beam", "Tera Blast", "Recover"],
      isMega: false,
      types: ["Normal"],
    },
  ],
};

describe("TeamDetailsModal", () => {
  it("renders inline sets with native Champions SPs and Level-50 stats with zero fetch calls", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    render(<TeamDetailsModal team={SAMPLE_INLINE_TEAM} onClose={vi.fn()} />);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByText("Pikalytics Sample")).toBeTruthy();
    expect(screen.getByText(/SPs: 2 HP \/ 32 Atk \/ 32 Spe · 66\/66 SP/)).toBeTruthy();
    expect(screen.getByText(/SPs: 32 HP \/ 18 Def \/ 16 SpA · 66\/66 SP/)).toBeTruthy();
    expect(screen.getByText(/IVs: 0 Atk \/ 0 Spe/)).toBeTruthy();
    expect(screen.queryByText(/EVs:/)).toBeNull();
    // Exact Level-50 stats for Garchomp (base 108/130/95/80/85/102, Jolly, 2/32/0/0/0/32 SP):
    // HP = 108 + 2 + 75 = 185, Atk = 130 + 32 + 20 = 182, Spe = floor((102 + 32 + 20) * 1.1) = 169
    expect(screen.getByText(/Stats: 185 HP \/ 182 Atk/)).toBeTruthy();
  });

  it("fetches /api/providers/fetch-paste with { url, regulationId } when sets are not inline", async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({
          team: SAMPLE_INLINE_TEAM,
          warnings: [],
          convertedFromEvs: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const summaryOnly: Team = {
      id: "labmaus:abc",
      name: "LabMaus Remote Team",
      regulationId: "m-d",
      sourceProvider: "labmaus",
      sourceUrl: "https://pokepast.es/abc123",
      pokemon: [],
    };

    render(<TeamDetailsModal team={summaryOnly} regulationId="m-c" onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText(/SPs: 2 HP \/ 32 Atk \/ 32 Spe · 66\/66 SP/)).toBeTruthy();
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/providers/fetch-paste");
    expect(JSON.parse(String(init.body))).toEqual({
      url: "https://pokepast.es/abc123",
      regulationId: "m-c",
    });
  });
});
