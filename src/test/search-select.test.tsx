import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SelectField } from "@/components/beanz/field";
import { matchingChoices, type SelectChoice } from "@/components/beanz/search-select";

const choice = (label: string, group = ""): SelectChoice => ({ value: label, label, group, disabled: false });

describe("dropdown search", () => {
  it("keeps the choices holding every typed word, in any letter case", () => {
    const choices = [choice("Iced Latte", "Cold drinks"), choice("Latte", "Hot drinks"), choice("Tea", "Hot drinks")];
    expect(matchingChoices(choices, "").map((item) => item.label)).toEqual(["Iced Latte", "Latte", "Tea"]);
    expect(matchingChoices(choices, "LATTE").map((item) => item.label)).toEqual(["Iced Latte", "Latte"]);
    expect(matchingChoices(choices, "latte iced").map((item) => item.label)).toEqual(["Iced Latte"]);
    expect(matchingChoices(choices, "hot").map((item) => item.label)).toEqual(["Latte", "Tea"]);
    expect(matchingChoices(choices, "juice")).toEqual([]);
  });

  it("narrows the list while typing and hands the picked value to the form", () => {
    const changed = vi.fn();
    render(
      <SelectField id="group" label="Group" value="" onChange={(event) => changed(event.target.value)}>
        <option value="">Choose a group</option>
        <option value="g1">Coffee</option>
        <option value="g2">Juices</option>
      </SelectField>,
    );
    fireEvent.click(screen.getByLabelText("Group"));
    fireEvent.change(screen.getByLabelText("Search Group"), { target: { value: "jui" } });
    expect(screen.getAllByRole("option").map((item) => item.textContent)).toEqual(["Juices"]);
    fireEvent.click(screen.getByRole("option", { name: "Juices" }));
    expect(changed).toHaveBeenCalledWith("g2");
  });
});
