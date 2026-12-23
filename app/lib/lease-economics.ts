import type {
  EffectiveLeaseEconomics,
  ExtractedLeaseTerms,
  LeaseRedFlag,
  LeaseRiskLevel,
} from "@/app/lib/lease-types";

export function calculateEffectiveLeaseEconomics(
  terms: ExtractedLeaseTerms,
): EffectiveLeaseEconomics {
  const missingInputs: string[] = [];
  const notes: string[] = [];

  if (terms.base_rent_rm === null) missingInputs.push("base_rent_rm");
  if (!terms.term_months || terms.term_months <= 0) {
    missingInputs.push("term_months");
  }

  const base = terms.base_rent_rm ?? 0;
  const service = terms.service_charge_rm ?? 0;
  const ap = terms.ap_fee_rm ?? 0;
  const hvac = terms.hvac_or_utility_rm ?? 0;

  const grossMonthlyCashRm =
    terms.base_rent_rm !== null ? base + service + ap + hvac : null;

  const termMonths =
    terms.term_months && terms.term_months > 0 ? terms.term_months : 36;
  const rentFreeMonths =
    terms.rent_free_fitout_days && terms.rent_free_fitout_days > 0
      ? terms.rent_free_fitout_days / 30
      : 0;

  const amortizedRentFreeCreditRm =
    terms.base_rent_rm !== null && rentFreeMonths > 0
      ? (base * rentFreeMonths) / termMonths
      : 0;

  const effectiveMonthlyRentRm =
    grossMonthlyCashRm !== null
      ? Math.max(0, Math.round(grossMonthlyCashRm - amortizedRentFreeCreditRm))
      : null;

  if (rentFreeMonths > 0 && terms.base_rent_rm !== null) {
    notes.push(
      `Amortized ${terms.rent_free_fitout_days} rent-free days across ${termMonths} months (-RM ${Math.round(amortizedRentFreeCreditRm).toLocaleString("en-MY")}/mo).`,
    );
  }

  if (terms.turnover_rent_pct && terms.turnover_rent_pct > 0) {
    notes.push(
      `Turnover/GTC rent of ${terms.turnover_rent_pct}% is not added to base effective rent; model against monthly gold/watch/bag revenue.`,
    );
  }

  const depositMonths =
    (terms.security_deposit_months ?? 0) + (terms.utility_deposit_months ?? 0);
  const estimatedTotalDepositsRm =
    terms.base_rent_rm !== null && depositMonths > 0
      ? Math.round(base * depositMonths)
      : null;

  return {
    gross_monthly_cash_rm:
      grossMonthlyCashRm !== null ? Math.round(grossMonthlyCashRm) : null,
    amortized_rent_free_credit_rm: Math.round(amortizedRentFreeCreditRm),
    effective_monthly_rent_rm: effectiveMonthlyRentRm,
    estimated_total_deposits_rm: estimatedTotalDepositsRm,
    missing_inputs: missingInputs,
    notes,
  };
}

export function deriveDeterministicRedFlags(
  terms: ExtractedLeaseTerms,
  economics: EffectiveLeaseEconomics,
): LeaseRedFlag[] {
  const flags: LeaseRedFlag[] = [];

  if (terms.base_rent_rm === null) {
    flags.push({
      code: "MISSING_TERM",
      severity: "High",
      title: "Base rent not clearly extracted",
      detail: "Verify the rent schedule manually before approving economics.",
      citation: "Document-wide",
    });
  }

  if ((terms.security_deposit_months ?? 0) >= 3) {
    flags.push({
      code: "HIGH_DEPOSIT",
      severity: "Medium",
      title: "Elevated security deposit",
      detail: `Security deposit is ${terms.security_deposit_months} months; confirm refundability and cash-tie-up impact.`,
      citation: "Deposits schedule",
    });
  }

  if ((terms.lock_in_months ?? 0) >= 24) {
    flags.push({
      code: "LONG_LOCK_IN",
      severity: "Medium",
      title: "Long lock-in period",
      detail: `Lock-in is ${terms.lock_in_months} months; review early-exit and assignment clauses.`,
      citation: "Term / Termination clause",
    });
  }

  if ((terms.turnover_rent_pct ?? 0) > 0) {
    flags.push({
      code: "TURNOVER_RENT",
      severity: "Medium",
      title: "Turnover / percentage rent clause present",
      detail: `Includes ${terms.turnover_rent_pct}% turnover component alongside fixed charges.`,
      citation: "Rent / GTC clause",
    });
  }

  if (economics.missing_inputs.includes("term_months")) {
    flags.push({
      code: "MISSING_TERM",
      severity: "Medium",
      title: "Lease term missing",
      detail: "Term length could not be confirmed; effective rent amortization is approximate.",
      citation: "Term clause",
    });
  }

  return flags;
}

export function computeOverallLeaseRisk(flags: LeaseRedFlag[]): LeaseRiskLevel {
  if (flags.some((f) => f.severity === "High")) return "High";
  if (flags.some((f) => f.severity === "Medium")) return "Medium";
  return "Low";
}