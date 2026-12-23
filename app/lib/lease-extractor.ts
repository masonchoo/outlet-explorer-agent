import type { ExtractionMethod } from "@/app/lib/lease-types";

export interface ExtractedDocument {
  text: string;
  pageCount: number;
  extractionMethod: ExtractionMethod;
  diagnostic?: string;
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

function ensureServerPdfGlobals() {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.DOMMatrix === "undefined") {
    g.DOMMatrix = class DOMMatrixPolyfill {
      a = 1;
      b = 0;
      c = 0;
      d = 1;
      e = 0;
      f = 0;
      constructor(_init?: unknown) {}
      multiplySelf() {
        return this;
      }
      translateSelf() {
        return this;
      }
      scaleSelf() {
        return this;
      }
      rotateSelf() {
        return this;
      }
      invertSelf() {
        return this;
      }
      transformPoint(pt?: { x?: number; y?: number }) {
        return { x: pt?.x ?? 0, y: pt?.y ?? 0 };
      }
    };
  }
}

async function tryExternalOcrFallback(
  buffer: Buffer,
  fileName: string,
): Promise<string | null> {
  const ocrUrl = process.env.LEASE_OCR_API_URL?.trim();
  const ocrKey = process.env.LEASE_OCR_API_KEY?.trim();

  if (!ocrUrl) return null;

  try {
    const form = new FormData();
    const bytes = new Uint8Array(buffer);
    form.append(
      "file",
      new Blob([bytes], { type: "application/pdf" }),
      fileName || "lease.pdf",
    );

    const headers: Record<string, string> = {};
    if (ocrKey) {
      headers.Authorization = `Bearer ${ocrKey}`;
    }

    const res = await fetch(ocrUrl, {
      method: "POST",
      headers,
      body: form,
      signal: AbortSignal.timeout(45_000),
    });

    if (!res.ok) {
      console.warn(`[lease-extractor] OCR fallback HTTP ${res.status}`);
      return null;
    }

    const data = (await res.json().catch(() => null)) as {
      text?: unknown;
      extracted_text?: unknown;
    } | null;

    const text =
      typeof data?.text === "string"
        ? data.text.trim()
        : typeof data?.extracted_text === "string"
          ? data.extracted_text.trim()
          : "";

    return text.length >= 40 ? text : null;
  } catch (err) {
    console.warn("[lease-extractor] OCR fallback failed:", err);
    return null;
  }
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

  let cleaned = "";
  let pageCount = 1;
  let parserErrorMessage: string | null = null;

  try {
    ensureServerPdfGlobals();
    const mod = (await import("pdf-parse")) as Record<string, unknown>;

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
      parserErrorMessage = "pdf-parse export shape not recognized.";
    }
  } catch (err) {
    parserErrorMessage =
      err instanceof Error ? err.message : "Unknown pdf-parse runtime error.";
    console.error("[lease-extractor] pdf-parse failed:", err);
  }

  if (cleaned.length >= 120) {
    return {
      text: cleaned,
      pageCount,
      extractionMethod: "text_pdf",
    };
  }

  const ocrText = await tryExternalOcrFallback(buffer, params.file.name);
  if (ocrText) {
    return {
      text: ocrText,
      pageCount,
      extractionMethod: "text_pdf",
      diagnostic: "Extracted via OCR fallback.",
    };
  }

  if (pasted.length >= 120) {
    return {
      text: pasted,
      pageCount,
      extractionMethod: "pasted_text",
      diagnostic:
        parserErrorMessage ??
        "PDF had little/no selectable text; used pasted lease text.",
    };
  }

  return {
    text: cleaned,
    pageCount,
    extractionMethod: "ocr_vision_needed",
    diagnostic: parserErrorMessage
      ? `PDF parser error: ${parserErrorMessage}`
      : `Extracted ${cleaned.length} characters from ${pageCount} page(s) (likely scanned/image PDF or encrypted).`,
  };
}