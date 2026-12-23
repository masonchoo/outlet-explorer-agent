import type { ExtractionMethod } from "@/app/lib/lease-types";

export interface ExtractedDocument {
  text: string;
  pageCount: number;
  extractionMethod: ExtractionMethod;
}

type PdfParseV2Instance = {
  getText: () => Promise<{
    text?: string;
    total?: number;
    pages?: unknown[];
  }>;
  destroy?: () => Promise<void>;
};

type PdfParseV2Constructor = new (opts: { data: Buffer }) => PdfParseV2Instance;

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

  try {
    const mod = (await import("pdf-parse")) as Record<string, unknown>;
    let cleaned = "";
    let pageCount = 1;

    if (typeof mod.PDFParse === "function") {
      const PDFParseClass = mod.PDFParse as PdfParseV2Constructor;
      const parser = new PDFParseClass({ data: buffer });
      try {
        const result = await parser.getText();
        cleaned = (result.text ?? "").trim();
        pageCount = Math.max(
          1,
          Number(result.total) ||
            (Array.isArray(result.pages) ? result.pages.length : 1),
        );
      } finally {
        await parser.destroy?.().catch(() => undefined);
      }
    } else if (typeof mod.default === "function") {
      const pdfParseFn = mod.default as (
        buf: Buffer,
      ) => Promise<{ text?: string; numpages?: number }>;
      const parsed = await pdfParseFn(buffer);
      cleaned = (parsed.text ?? "").trim();
      pageCount = Math.max(1, Number(parsed.numpages) || 1);
    } else {
      return {
        text: pasted,
        pageCount: 1,
        extractionMethod: "ocr_vision_needed",
      };
    }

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