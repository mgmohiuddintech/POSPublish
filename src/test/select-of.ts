import { screen } from "@testing-library/react";

/** The select behind a searchable dropdown, found by the dropdown's label. */
export function selectOf(label: string): HTMLSelectElement {
  const button = screen.getByLabelText(label);
  const select = document.querySelector(`select[data-select-for="${button.id}"]`);
  if (!(select instanceof HTMLSelectElement)) throw new Error(`No dropdown labelled ${label}`);
  return select;
}
