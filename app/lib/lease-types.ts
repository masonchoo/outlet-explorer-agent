export type LeaseRiskLevel = "Low" | "Medium" | "High";
export type LeaseDocumentType =
  | "LOO"
  | "TENANCY_AGREEMENT"
  | "ADDENDUM"
  | "OTHER";
export type ExtractionMethod =
  | "text_pdf"
  | "pasted_text"
  | "ocr_vision_needed";

export interface ExtractedLeaseTerms {
  property_or_lot: string | null;
  term_months: number | null;
  rent_free_fitout_days: number | null;
  base_rent_rm: number | null;
  service_charge_rm: number | null;
  ap_fee_rm: number | null;
  hvac_or_utility_rm: number | null;
  turnover_rent_pct: number | null;
  security_deposit_months: number | null;
  utility_deposit_months: number | null;
  lock_in_months: number | null;
  termination_notice_days: number | null;
  renewal_option: string | null;
  permitted_use: string | null;
  security_or_safe_restrictions: string | null;
  reinstatement_obligation: string | null;
  confidence_notes: string[];
}

export interface LeaseRedFlag {
  code:
    | "TURNOVER_RENT"
    | "LONG_LOCK_IN"
    | "HIGH_DEPOSIT"
    | "RESTRICTED_USE"
    | "SECURITY_SAFE_CLAUSE"
    | "HEAVY_REINSTATEMENT"
    | "HIDDEN_FEES"
    | "MISSING_TERM";
  severity: LeaseRiskLevel;
  title: string;
  detail: string;
  citation: string; // e.g. "Page 4 / Clause 12.2"
}

export interface EffectiveLeaseEconomics {
  gross_monthly_cash_rm: number | null;
  amortized_rent_free_credit_rm: number;
  effective_monthly_rent_rm: number | null;
  estimated_total_deposits_rm: number | null;
  missing_inputs: string[];
  notes: string[];
}

export interface LeaseScanResponse {
  document_name: string;
  document_type: LeaseDocumentType;
  extraction_method: ExtractionMethod;
  page_count: number;
  overall_risk: LeaseRiskLevel;
  extracted_terms: ExtractedLeaseTerms;
  effective_economics: EffectiveLeaseEconomics;
  red_flags: LeaseRedFlag[];
  summary_markdown: string;
  requires_ocr_fallback: boolean;
}