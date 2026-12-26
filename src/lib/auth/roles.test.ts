import { describe, expect, it } from "vitest";
import { toViewer } from "./roles";

const investorOrg = { id: "o1", name: "Investor A", type: "investor" };

describe("toViewer", () => {
  it("accepts each role", () => {
    expect(toViewer({ id: "1", role: "prudent", full_name: "Ada", organization: null })).toEqual({
      id: "1", role: "prudent", name: "Ada", organization: null,
    });
    expect(toViewer({ id: "2", role: "investor", full_name: "Bo", organization: investorOrg })).toEqual({
      id: "2", role: "investor", name: "Bo", organization: { id: "o1", name: "Investor A" },
    });
    expect(
      toViewer({ id: "3", role: "investee", full_name: "Cy", organization: { id: "o2", name: "Alpha", type: "investee" } }),
    ).toMatchObject({ role: "investee", organization: { name: "Alpha" } });
  });

  it("falls back to the organisation when there is no name", () => {
    expect(toViewer({ id: "2", role: "investor", full_name: " ", organization: investorOrg })?.name).toBe("Investor A");
  });

  it.each([
    ["no profile", null],
    ["an unknown role", { id: "1", role: "auditor", full_name: "X", organization: investorOrg }],
    ["an investor with no organisation", { id: "1", role: "investor", full_name: "X", organization: null }],
    ["an investee with no organisation", { id: "1", role: "investee", full_name: "X", organization: null }],
    ["an investee in an investor's organisation", { id: "1", role: "investee", full_name: "X", organization: investorOrg }],
  ])("rejects %s", (_case, row) => {
    expect(toViewer(row)).toBeNull();
  });
});
