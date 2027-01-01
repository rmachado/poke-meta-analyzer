// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Sprite from "./Sprite";

afterEach(cleanup);

describe("Sprite", () => {
  it("recovers from failed state when info changes to a different Pokémon", () => {
    const { rerender } = render(
      <Sprite
        info={{ species: "Porygon2", dexNum: 233, item: "Eviolite", isMega: false }}
        title="Porygon2"
        size={40}
      />,
    );

    const firstImg = screen.getByRole("img", { name: "Porygon2" }) as HTMLImageElement;
    expect(firstImg.getAttribute("src")).toBe(
      "https://www.serebii.net/pokemonhome/pokemon/small/233.png",
    );

    // Simulate image load error -> shows fallback
    fireEvent.error(firstImg);
    expect(screen.queryByRole("img", { name: "Porygon2" })).toBeNull();
    expect(screen.getByTitle("Porygon2").textContent).toBe("P");

    // Change info to a different valid Pokémon -> recovers cleanly
    rerender(
      <Sprite
        info={{ species: "Gyarados", dexNum: 130, item: "Gyaradosite", isMega: false }}
        title="Gyarados"
        size={40}
      />,
    );

    const secondImg = screen.getByRole("img", { name: "Gyarados" }) as HTMLImageElement;
    expect(secondImg.getAttribute("src")).toBe(
      "https://www.serebii.net/pokemonhome/pokemon/small/130-m.png",
    );
  });
});
