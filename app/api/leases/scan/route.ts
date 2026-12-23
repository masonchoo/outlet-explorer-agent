import { NextResponse } from "next/server";
import { extractLeaseTextFromUpload } from "@/app/lib/lease-extractor";
import {
  calculateEffectiveLeaseEconomics,
  computeOverallLeaseRisk,
  deriveDeterministicRedFlags,
} from "@/app/lib/lease-economics";
import type {
  ExtractedLeaseTerms,
  LeaseDocumentType,
  LeaseRedFlag,
  LeaseScanResponse,
} from "@/app/lib/lease-types";

export const maxDuration = 60;
const LLM_TIMEOUT_MS = 55_000;

function resolveAiProvider() {
  const deepseekKey = process.env.DEEPSEEK_API_KEY?.trim();
  const preference = (process.env.AI_PROVIDER || "").toLowerCase();

  if (preference !== "omlx" && deepseekKey) {
    const model = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat";
    return {
      provider: "deepseek" as const,
      apiUrl: (
        process.env.DEEPSEEK_API_URL?.trim() || "https://api.deepseek.com"
      ).replace(/\/+$/, ""),
      apiKey: deepseekKey,
      model,
      jsonMode: !/reasoner/i.test(model),
    };
  }

  const omlxUrl = process.env.OMLX_API_URL?.trim();
  const omlxModel = (
    process.env.OMLX_ANALYZE_MODEL || process.env.OMLX_MODEL
  )?.trim();

  if (omlxUrl && omlxModel) {
    return {
      provider: "omlx" as const,
      apiUrl: omlxUrl.replace(/\/+$/, ""),
      apiKey: process.env.OMLX_API_KEY?.trim() || "",
      model: omlxModel,
      jsonMode: false,
    };
  }

  return null;
}

function emptyTerms(): ExtractedLeaseTerms {
  return {
    property_or_lot: null,
    term_months: null,
    rent_free_fitout_days: null,
    base_rent_rm: null,
    service_charge_rm: null,
    ap_fee_rm: null,
    hvac_or_utility_rm: null,
    turnover_rent_pct: null,
    security_deposit_months: null,
    utility_deposit_months: null,
    lock_in_months: null,
    termination_notice_days: null,
    renewal_option: null,
    permitted_use: null,
    security_or_safe_restrictions: null,
    reinstatement_obligation: null,
    confidence_notes: [],
  };
}

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const rawText = String(formData.get("text") ?? "");
    const docTypeRaw = String(formData.get("documentType") ?? "OTHER");
    const documentType: LeaseDocumentType = [
      "LOO",
      "TENANCY_AGREEMENT",
      "ADDENDUM",
      "OTHER",
    ].includes(docTypeRaw)
      ? (docTypeRaw as LeaseDocumentType)
      : "OTHER";

    const uploadFile = file instanceof File && file.size > 0 ? file : null;
    const documentName = uploadFile?.name || "Pasted lease excerpt";

    const extracted = await extractLeaseTextFromUpload({
      file: uploadFile,
      rawText,
    });

    if (extracted.extractionMethod === "ocr_vision_needed" && !extracted.text) {
      const empty = emptyTerms();
      const economics = calculateEffectiveLeaseEconomics(empty);
      const reason =
        extracted.diagnostic ||
        "No selectable text layer was found. Run OCR or vision-page extraction before trusting economics.";

      const response: LeaseScanResponse = {
        document_name: documentName,
        document_type: documentType,
        extraction_method: "ocr_vision_needed",
        page_count: extracted.pageCount,
        overall_risk: "High",
        extracted_terms: empty,
        effective_economics: economics,
        red_flags: [
          {
            code: "MISSING_TERM",
            severity: "High",
            title: "Scanned PDF requires OCR / vision fallback",
            detail: reason,
            citation: "PDF text layer",
          },
        ],
        summary_markdown: `${reason} Paste key clauses in the Lease scan tab or configure OCR fallback to extract terms.`,
        requires_ocr_fallback: true,
      };
      return NextResponse.json(response, { status: 200 });
    }

    const ai = resolveAiProvider();
    if (!ai) {
      return NextResponse.json(
        { error: "No AI provider configured for lease analysis." },
        { status: 503 },
      );
    }

    const clippedText = extracted.text.slice(0, 28_000);
    const prompt = `Extract retail lease terms for Jewel Cafe (pre-owned gold, jewellery, luxury watches, designer bags) from this contract text.
Return ONLY valid JSON matching:
{
  "terms": {
    "property_or_lot": string | null,
    "term_months": number | null,
    "rent_free_fitout_days": number | null,
    "base_rent_rm": number | null,
    "service_charge_rm": number | null,
    "ap_fee_rm": number | null,
    "hvac_or_utility_rm": number | null,
    "turnover_rent_pct": number | null,
    "security_deposit_months": number | null,
    "utility_deposit_months": number | null,
    "lock_in_months": number | null,
    "termination_notice_days": number | null,
    "renewal_option": string | null,
    "permitted_use": string | null,
    "security_or_safe_restrictions": string | null,
    "reinstatement_obligation": string | null,
    "confidence_notes": string[]
  },
  "ai_red_flags": [
    { "code": "RESTRICTED_USE", "severity": "Low|Medium|High", "title": string, "detail": string, "citation": string }
  ],
  "summary_markdown": string
}

Lease text:
${clippedText}`;

    const aiRes = await fetch(`${ai.apiUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ai.apiKey}`,
      },
      body: JSON.stringify({
        model: ai.model,
        temperature: 0.1,
        max_tokens: 1200,
        messages: [
          {
            role: "system",
            content:
              "You extract commercial lease terms accurately and cite clauses. Never give formal legal advice. Return JSON only.",
          },
          { role: "user", content: prompt },
        ],
        ...(ai.provider === "deepseek" && ai.jsonMode
          ? { response_format: { type: "json_object" } }
          : {}),
      }),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });

    if (!aiRes.ok) {
      throw new Error(`AI provider error: ${aiRes.status}`);
    }

    const aiJson = (await aiRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = aiJson.choices?.[0]?.message?.content ?? "{}";
    const cleaned = rawContent
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    const parsed = JSON.parse(cleaned) as {
      terms?: Partial<ExtractedLeaseTerms>;
      ai_red_flags?: LeaseRedFlag[];
      summary_markdown?: string;
    };

    const terms: ExtractedLeaseTerms = {
      ...emptyTerms(),
      ...(parsed.terms ?? {}),
    };
    const economics = calculateEffectiveLeaseEconomics(terms);
    const deterministicFlags = deriveDeterministicRedFlags(terms, economics);
    const aiFlags = Array.isArray(parsed.ai_red_flags)
      ? parsed.ai_red_flags
      : [];
    const redFlags = [...deterministicFlags, ...aiFlags];
    const overallRisk = computeOverallLeaseRisk(redFlags);

    const response: LeaseScanResponse = {
      document_name: documentName,
      document_type: documentType,
      extraction_method: extracted.extractionMethod,
      page_count: extracted.pageCount,
      overall_risk: overallRisk,
      extracted_terms: terms,
      effective_economics: economics,
      red_flags: redFlags,
      summary_markdown:
        parsed.summary_markdown?.trim() ||
        "Lease extracted. Review red flags and effective rent before signing.",
      requires_ocr_fallback: false,
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error("[leases/scan]", error);
    return NextResponse.json(
      { error: "Failed to scan lease document." },
      { status: 500 },
    );
  }
}