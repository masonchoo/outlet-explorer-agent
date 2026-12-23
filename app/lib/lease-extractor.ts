import type { ExtractionMethod } from "@/app/lib/lease-types";

export interface ExtractedDocument {
  text: string;
  pageCount: number;
  extractionMethod: ExtractionMethod;
}

export async function extractLeaseTextFromUpload(params: {
  file?: File | null;
  rawText?: string;
}): Promise<ExtractedDocument> {
  const pasted = (params.rawText ?? "").trim();

  if (!params.file) {
    return {
      text: pasted,
      pageCount: Math.max(1, Math.ceil(pasted.length / 2500)),
      extractionMethod: "pasted_text",
    };
  }

  const buffer = Buffer.from(await params.file.arrayBuffer());
  const isPdf =
    params.file.type === "application/pdf" ||
    params.file.name.toLowerCase().endsWith(".pdf");

  if (!isPdf) {
    const text = buffer.toString("utf8").trim() || pasted;
    return {
      text,
      pageCount: 1,
      extractionMethod: "pasted_text",
    };
  }

  // Optional text-layer extraction: install `pdf-parse` if you want digital PDFs
  // parsed server-side without OCR. If empty/scanned, flag for OCR/vision fallback.
  try {
    const mod = await import("pdf-parse");
    const pdfParse = mod.default;
    const parsed = await pdfParse(buffer);
    const cleaned = (parsed.text ?? "").trim();
    const pageCount = Math.max(1, Number(parsed.numpages) || 1);

    if (cleaned.length < 120) {
      return {
        text: cleaned,
        pageCount,
        extractionMethod: "ocr_vision_needed",
      };
    }

    return {
      text: cleaned,
      pageCount,
      extractionMethod: "text_pdf",
    };
  } catch {
    return {
      text: pasted,
      pageCount: 1,
      extractionMethod: "ocr_vision_needed",
    };
  }
}