export const PDF_IMPORT_LIMITS = Object.freeze({
  bytes: 15 * 1024 * 1024,
  pages: 50,
  characters: 120_000,
});

class PdfImportError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "PdfImportError";
    this.code = code;
  }
}

const cancelled = () => new PdfImportError("cancelled", "PDF import canceled.");

async function readPageText(page, remaining) {
  const reader = page.streamTextContent().getReader();
  const parts = [];
  let length = 0;
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        return { text: parts.join("").trim(), length };
      }
      for (const item of value.items) {
        if (typeof item.str !== "string") continue;
        const end = item.hasEOL ? "\n" : "";
        length += item.str.length + end.length;
        if (length > remaining) {
          throw new PdfImportError("too-much-text", "This PDF contains too much text. Try a shorter PDF.");
        }
        parts.push(item.str + end);
      }
    }
  } finally {
    // Do not wait for a reply from a worker that may be shutting down.
    if (!finished) void reader.cancel().catch(() => {});
    reader.releaseLock();
    page.cleanup();
  }
}

export async function importPdf(file, { signal, onProgress } = {}) {
  if (signal?.aborted) throw cancelled();
  if (!file?.name || !/\.pdf$/i.test(file.name) || typeof file.arrayBuffer !== "function" || !file.size) {
    throw new PdfImportError("invalid-file", "Choose a non-empty PDF file.");
  }
  if (file.size > PDF_IMPORT_LIMITS.bytes) {
    throw new PdfImportError("file-too-large", "Choose a PDF that is 15 MB or smaller.");
  }

  let port;
  let worker;
  let task;
  let onAbort;
  let onWorkerError;
  let timer;
  let stopped = false;
  const interruption = new Promise((_, reject) => {
    const stop = error => {
      stopped = true;
      reject(error);
    };
    onAbort = () => stop(cancelled());
    onWorkerError = () => stop(new PdfImportError("unreadable", "The PDF reader could not start. Try opening the file again."));
    timer = setTimeout(() => stop(new PdfImportError("unreadable", "Reading this PDF took too long. Try a shorter PDF.")), 45_000);
  });
  signal?.addEventListener("abort", onAbort, { once: true });

  const read = async () => {
    const data = new Uint8Array(await file.arrayBuffer());
    if (stopped) return;
    if (!new TextDecoder().decode(data.subarray(0, 1024)).includes("%PDF-")) {
      throw new PdfImportError("invalid-file", "This file does not look like a PDF.");
    }

    const [pdf, { default: workerUrl }] = await Promise.all([
      import("pdfjs-dist/legacy/build/pdf.mjs"),
      import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
    ]);
    if (stopped) return;
    // Create one same-origin worker per import, so slow or canceled PDFs do not block another import.
    port = new Worker(workerUrl, { type: "module" });
    port.addEventListener("error", onWorkerError, { once: true });
    worker = pdf.PDFWorker.create({ port });
    task = pdf.getDocument({
      data, worker, enableXfa: false, disableWorkerRendering: true,
      disableFontFace: true, useWorkerFetch: false, useWasm: false, stopAtErrors: true,
      verbosity: pdf.VerbosityLevel.ERRORS,
    });
    const document = await task.promise;
    if (stopped) return;
    if (document.numPages > PDF_IMPORT_LIMITS.pages) {
      throw new PdfImportError("too-many-pages", "Choose a PDF with 50 pages or fewer.");
    }

    const pages = [];
    let remaining = PDF_IMPORT_LIMITS.characters;
    for (let number = 1; number <= document.numPages && !stopped; number++) {
      const page = await document.getPage(number);
      if (stopped) break;
      const { text, length } = await readPageText(page, remaining);
      if (stopped) break;
      remaining -= length;
      if (text) pages.push({ number, text });
      onProgress?.({ pageNumber: number, pageCount: document.numPages });
    }
    if (!pages.length) {
      throw new PdfImportError("no-text", "No selectable text was found. Scanned PDFs are not supported.");
    }
    return { name: file.name, pages };
  };

  try {
    return await Promise.race([interruption, read()]);
  } catch (error) {
    if (error instanceof PdfImportError) throw error;
    if (error?.name === "PasswordException") {
      throw new PdfImportError("password-protected", "This PDF is password protected. Choose an unlocked copy.");
    }
    throw new PdfImportError("unreadable", "Couldn’t read this PDF. Try another file.");
  } finally {
    stopped = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    port?.removeEventListener("error", onWorkerError);
    if (task) void task.destroy().catch(() => {});
    worker?.destroy();
    port?.terminate();
  }
}
