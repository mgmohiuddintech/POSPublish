import { describe, expect, it } from "vitest";
import { allRows, PAGE_ROWS } from "@/integrations/beanz/all-rows";

const list = Array.from({ length: PAGE_ROWS * 2 + 5 }, (_, index) => index);

describe("reading a long list", () => {
  it("keeps asking until the list ends, so nothing after the first page is lost", async () => {
    const result = await allRows(async (from, to) => ({ data: list.slice(from, to + 1), error: null }));
    expect(result.data).toEqual(list);
  });

  it("reports a failed page instead of a shorter list", async () => {
    const result = await allRows(async (from, to) =>
      from === 0 ? { data: list.slice(from, to + 1), error: null } : { data: null, error: { message: "down" } },
    );
    expect(result).toEqual({ data: null, error: { message: "down" } });
  });
});
