import { importPdf, PDF_IMPORT_LIMITS } from "./pdf-import";

const { getDocument, createWorker } = vi.hoisted(() => ({
  getDocument: vi.fn(),
  createWorker: vi.fn(),
}));

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument,
  PDFWorker: { create: createWorker },
  VerbosityLevel: { ERRORS: 0 },
}));
vi.mock("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url", () => ({
  default: "/assets/local-pdf.worker.mjs",
}));

const workerDestroy = vi.fn();
let createPort;

function syntheticFile({ name = "Station survey.pdf", content = "%PDF-1.7\nFictional only", size } = {}) {
  const data = new TextEncoder().encode(content);
  return { name, size: size ?? data.byteLength, arrayBuffer: vi.fn().mockResolvedValue(data.buffer) };
}

function syntheticPage(...items) {
  return {
    streamTextContent: vi.fn(() => new ReadableStream({
      start(controller) {
        controller.enqueue({ items });
        controller.close();
      },
    })),
    cleanup: vi.fn(),
  };
}

function mockDocument(pages, numPages = pages.length) {
  const getPage = vi.fn(async number => pages[number - 1]);
  const destroy = vi.fn().mockResolvedValue();
  getDocument.mockReturnValue({ promise: Promise.resolve({ numPages, getPage }), destroy });
  return { getPage, destroy };
}

beforeEach(() => {
  createPort = vi.fn(function FakeWorker() {
    this.addEventListener = vi.fn();
    this.removeEventListener = vi.fn();
    this.terminate = vi.fn();
  });
  vi.stubGlobal("Worker", createPort);
  createWorker.mockReturnValue({ destroy: workerDestroy });
});

afterEach(() => vi.unstubAllGlobals());

test("extracts readable pages in order and preserves their real page numbers", async () => {
  const pages = [
    syntheticPage({ str: "The station", hasEOL: false }, { str: " opened.", hasEOL: true }, { str: "Morning survey." }),
    syntheticPage({ str: "  " }),
    syntheticPage({ str: "The evening count followed." }),
  ];
  const { getPage, destroy } = mockDocument(pages);
  const onProgress = vi.fn();

  await expect(importPdf(syntheticFile(), { onProgress })).resolves.toEqual({
    name: "Station survey.pdf",
    pages: [
      { number: 1, text: "The station opened.\nMorning survey." },
      { number: 3, text: "The evening count followed." },
    ],
  });

  expect(onProgress.mock.calls).toEqual([
    [{ pageNumber: 1, pageCount: 3 }],
    [{ pageNumber: 2, pageCount: 3 }],
    [{ pageNumber: 3, pageCount: 3 }],
  ]);
  const port = createPort.mock.instances[0];
  expect(createPort).toHaveBeenCalledWith("/assets/local-pdf.worker.mjs", { type: "module" });
  expect(createWorker).toHaveBeenCalledWith({ port });
  expect(getDocument.mock.calls[0][0]).toMatchObject({ data: expect.any(Uint8Array), useWorkerFetch: false });
  expect(getDocument.mock.calls[0][0]).not.toHaveProperty("url");
  expect(getPage).toHaveBeenCalledTimes(3);
  expect(pages.every(page => page.cleanup.mock.calls.length === 1)).toBe(true);
  expect(destroy).toHaveBeenCalledOnce();
  expect(workerDestroy).toHaveBeenCalledOnce();
  expect(port.terminate).toHaveBeenCalledOnce();
});

test("rejects oversized, non-PDF and mislabeled files before calling PDF.js", async () => {
  const tooLarge = syntheticFile({ size: PDF_IMPORT_LIMITS.bytes + 1 });
  const wrongExtension = syntheticFile({ name: "Interview.txt" });
  await expect(importPdf(tooLarge)).rejects.toMatchObject({ code: "file-too-large" });
  await expect(importPdf(wrongExtension)).rejects.toMatchObject({ code: "invalid-file" });
  await expect(importPdf(syntheticFile({ content: "not a PDF" }))).rejects.toMatchObject({
    code: "invalid-file",
  });
  expect(tooLarge.arrayBuffer).not.toHaveBeenCalled();
  expect(wrongExtension.arrayBuffer).not.toHaveBeenCalled();
  expect(getDocument).not.toHaveBeenCalled();
});

test("stops before reading pages if the PDF exceeds the page limit", async () => {
  const { getPage, destroy } = mockDocument([], PDF_IMPORT_LIMITS.pages + 1);
  await expect(importPdf(syntheticFile())).rejects.toMatchObject({ code: "too-many-pages" });
  expect(getPage).not.toHaveBeenCalled();
  expect(destroy).toHaveBeenCalled();
});

test("applies one output budget across pages while streaming text", async () => {
  mockDocument([
    syntheticPage({ str: "a".repeat(PDF_IMPORT_LIMITS.characters - 1) }),
    syntheticPage({ str: "Too much." }),
  ]);
  await expect(importPdf(syntheticFile())).rejects.toMatchObject({ code: "too-much-text" });
  expect(createPort.mock.instances[0].terminate).toHaveBeenCalled();
});

test("explains when there is no selectable text", async () => {
  mockDocument([syntheticPage({ str: "  ", hasEOL: true })]);
  await expect(importPdf(syntheticFile())).rejects.toMatchObject({ code: "no-text" });
});

test("handles a password-protected PDF without exposing a parser error", async () => {
  const error = Object.assign(new Error("internal parser details"), { name: "PasswordException" });
  getDocument.mockImplementation(() => ({
    promise: Promise.reject(error),
    destroy: vi.fn().mockResolvedValue(),
  }));
  await expect(importPdf(syntheticFile())).rejects.toMatchObject({
    code: "password-protected",
    message: "This PDF is password protected. Choose an unlocked copy.",
  });
  expect(createPort.mock.instances[0].terminate).toHaveBeenCalled();
});

test("interrupts a pending worker and never reports stale progress", async () => {
  const destroy = vi.fn().mockResolvedValue();
  getDocument.mockReturnValue({ promise: new Promise(() => {}), destroy });
  const onProgress = vi.fn();
  const controller = new AbortController();
  const result = importPdf(syntheticFile(), { signal: controller.signal, onProgress });
  const rejected = expect(result).rejects.toMatchObject({ code: "cancelled" });
  await vi.waitFor(() => expect(getDocument).toHaveBeenCalled());
  controller.abort();
  await rejected;
  expect(destroy).toHaveBeenCalledOnce();
  expect(createPort.mock.instances[0].terminate).toHaveBeenCalledOnce();
  expect(onProgress).not.toHaveBeenCalled();
});
