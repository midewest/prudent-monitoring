import { describe, it, expect } from "vitest";
import {
  outstandingExposure,
  investorExposure,
  deviationPct,
  isProcurementRisk,
  milestoneProgress,
  portfolioTotals,
  procurement,
  validateRepayment,
} from "./calculations";

describe("outstandingExposure", () => {
  it("subtracts repayments from capital deployed", () => {
    expect(outstandingExposure(100_000_000, [{ amount: 20_000_000 }])).toBe(80_000_000);
  });
  it("handles no repayments", () => {
    expect(outstandingExposure(50_000_000, [])).toBe(50_000_000);
  });
});

describe("amounts in kobo", () => {
  it("leaves nothing outstanding, and refuses nothing valid, because of rounding", () => {
    expect(outstandingExposure(0.3, [{ amount: 0.1 }])).toBe(0.2);
    expect(outstandingExposure(1.1, [{ amount: 0.9 }])).toBe(0.2);
    expect(outstandingExposure(100.3, [{ amount: 100.1 }, { amount: 0.2 }])).toBe(0);
    const outstanding = outstandingExposure(0.3, [{ amount: 0.1 }]);
    expect(validateRepayment({ amount: 0.2, outstanding })).toBeNull();
    expect(validateRepayment({ amount: 0.21, outstanding })).toMatch(/exceed/);
  });
  it("stays exact on the largest amount the app accepts", () => {
    expect(outstandingExposure(999_999_999_999.99, [{ amount: 0.01 }])).toBe(999_999_999_999.98);
  });
});

describe("milestoneProgress", () => {
  const TODAY = "2026-12-26";
  const stands = (milestone: Partial<Parameters<typeof milestoneProgress>[0]>, figures = {}) =>
    milestoneProgress({ status: "pending", dueDate: TODAY, targetVolume: null, targetRepaid: null, ...milestone }, { verifiedVolume: 80, repaid: 20_000_000, ...figures }, TODAY);

  it("meets a volume target from verified procurement, and a repayment target from the total repaid", () => {
    expect(stands({ targetVolume: 100 })).toEqual({ state: "upcoming", reached: 80, pct: 80 });
    expect(stands({ targetVolume: 80 })).toEqual({ state: "met", reached: 80, pct: 100 });
    expect(stands({ targetRepaid: 20_000_000 })).toEqual({ state: "met", reached: 20_000_000, pct: 100 });
    expect(stands({ targetRepaid: 50_000_000 })).toMatchObject({ state: "upcoming", pct: 40 });
  });
  it("counts nothing as reached until something is verified, and moves back if a figure does", () => {
    expect(stands({ targetVolume: 80 }, { verifiedVolume: null })).toEqual({ state: "upcoming", reached: 0, pct: 0 });
    expect(stands({ targetRepaid: 20_000_000, dueDate: "2026-12-20" }, { repaid: 15_000_000 })).toMatchObject({ state: "overdue" });
  });
  it("is overdue only once its due day has passed", () => {
    expect(stands({ dueDate: TODAY }).state).toBe("upcoming");
    expect(stands({ dueDate: "2026-12-25" }).state).toBe("overdue");
  });
  it("leaves one without a target to the report that confirms it", () => {
    expect(stands({ status: "completed", dueDate: "2026-01-01" })).toEqual({ state: "met", reached: null, pct: null });
  });
  it("is never overdue or met once withdrawn", () => {
    expect(stands({ status: "withdrawn", targetVolume: 80, dueDate: "2026-01-01" }).state).toBe("withdrawn");
  });
  it("isn't missed or met by a rounding error", () => {
    expect(stands({ targetRepaid: 0.3 }, { repaid: 0.1 + 0.2 }).state).toBe("met");
    expect(stands({ targetRepaid: 0.3 }, { repaid: 0.29 }).state).toBe("upcoming");
  });
});

describe("portfolioTotals", () => {
  it("adds up the seeded portfolio", () => {
    expect(portfolioTotals([
      { capitalDeployed: 100_000_000, repayments: [{ amount: 20_000_000 }] },
      { capitalDeployed: 50_000_000, repayments: [] },
      { capitalDeployed: 60_000_000, repayments: [{ amount: 10_000_000 }] },
    ])).toEqual({ deployed: 210_000_000, repaid: 30_000_000, outstanding: 180_000_000 });
  });
  it("is zero with no transactions", () => {
    expect(portfolioTotals([])).toEqual({ deployed: 0, repaid: 0, outstanding: 0 });
  });
});

describe("investorExposure", () => {
  it("Investor A (Alpha + Horizon) totals 130m", () => {
    expect(
      investorExposure([
        { capitalDeployed: 100_000_000, repayments: [{ amount: 20_000_000 }] },
        { capitalDeployed: 50_000_000, repayments: [] },
      ]),
    ).toBe(130_000_000);
  });
  it("Investor B (Meridian) totals 50m", () => {
    expect(
      investorExposure([
        { capitalDeployed: 60_000_000, repayments: [{ amount: 10_000_000 }] },
      ]),
    ).toBe(50_000_000);
  });
});

describe("deviationPct / isProcurementRisk", () => {
  it("80 of 100 is a 20% shortfall", () => {
    expect(deviationPct(100, 80)).toBe(20);
  });
  it("20% breaches a 10% threshold", () => {
    expect(isProcurementRisk(100, 80, 10)).toBe(true);
  });
  it("does not fire below threshold", () => {
    expect(isProcurementRisk(100, 95, 10)).toBe(false);
  });
  it("does not fire exactly on the threshold, whatever the numbers", () => {
    const wrong: string[] = [];
    let checked = 0;
    for (let expected = 1; expected <= 2000; expected++) {
      for (const threshold of [5, 10, 12.5, 15, 20, 25]) {
        // Volumes are stored to three decimals, so these are all ones the app can hold.
        const actual = (expected * (100 - threshold)) / 100;
        if (isProcurementRisk(expected, actual, threshold) !== false) wrong.push(`${actual} of ${expected} at ${threshold}%`);
        if (isProcurementRisk(expected, actual - 0.001, threshold) !== true) wrong.push(`just under ${actual} of ${expected} at ${threshold}%`);
        checked++;
      }
    }
    expect({ checked, wrong }).toEqual({ checked: 12_000, wrong: [] });
    expect(isProcurementRisk(100, 89.999, 10)).toBe(true);
  });
  it("throws on non-positive expected volume", () => {
    expect(() => deviationPct(0, 0)).toThrow();
    expect(() => isProcurementRisk(0, 0, 10)).toThrow();
  });
});

describe("procurement", () => {
  it("separates no target, not verified, within threshold and breach", () => {
    expect(procurement(null, null, 10)).toEqual({ status: "no-target" });
    expect(procurement(null, 80, 10)).toEqual({ status: "no-target" });
    expect(procurement(100, null, 10)).toEqual({ status: "unverified" });
    expect(procurement(100, 95, 10)).toEqual({ status: "within", shortfallPct: 5 });
    expect(procurement(100, 80, 10)).toEqual({ status: "breach", shortfallPct: 20 });
    expect(procurement(100, 0, 10)).toEqual({ status: "breach", shortfallPct: 100 });
  });
});

describe("validateRepayment", () => {
  it("rejects zero or negative", () => {
    expect(validateRepayment({ amount: 0, outstanding: 80_000_000 })).toMatch(/greater than zero/);
  });
  it("rejects more than outstanding", () => {
    expect(validateRepayment({ amount: 90_000_000, outstanding: 80_000_000 })).toMatch(/exceed/);
  });
  it("accepts a valid repayment", () => {
    expect(validateRepayment({ amount: 20_000_000, outstanding: 80_000_000 })).toBeNull();
  });
});
