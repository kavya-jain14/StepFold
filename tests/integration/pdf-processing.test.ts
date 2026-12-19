import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { processPdf, type PdfProcessingContext } from "../../src/tools/pdf/processing";
import { createBrowserToolRegistry } from "../../src/tools/registry";
import { planWorkflow } from "../../src/core";
import { pdfFixture, inspectPdf } from "../helpers/pdf";

const context = (): PdfProcessingContext => ({ signal: new AbortController().signal, reportProgress: vi.fn() });

describe("actual PDF page processing", () => {
  it("merges actual documents in collection order, preserving page geometry, rotation and content", async () => {
    const a = await pdfFixture("first.pdf", [100, 200]);
    const b = await pdfFixture("second.pdf", [300]);
    const ctx = context();
    const outputs = await processPdf({ inputs: [a, b], operation: { type: "merge", config: { filename: "merged.pdf" } } }, ctx);
    expect(outputs).toHaveLength(1);
    expect(outputs[0]!.name).toBe("merged.pdf");
    expect(outputs[0]!.blob.type).toBe("application/pdf");
    const original = [...await inspectPdf(a.blob), ...await inspectPdf(b.blob)];
    expect(await inspectPdf(outputs[0]!.blob)).toEqual(original);
    expect(ctx.reportProgress).toHaveBeenLastCalledWith(1);
  });

  it("splits consecutive groups and names each result according to its pages", async () => {
    const source = await pdfFixture("book.pdf", [100, 200, 300, 400, 500]);
    const outputs = await processPdf({ inputs: [source], operation: { type: "split", config: { pagesPerFile: 2 } } }, context());
    expect(outputs.map(({ name }) => name)).toEqual(["book-pages-1-2.pdf", "book-pages-3-4.pdf", "book-page-5.pdf"]);
    const pages = (await Promise.all(outputs.map(({ blob }) => inspectPdf(blob)))).flat();
    expect(pages).toEqual(await inspectPdf(source.blob));
  });

  it("reorders pages by explicit permutation and supports reverse across a batch with distinct sizes", async () => {
    const source = await pdfFixture("book.pdf", [100, 200, 300]);
    const expected = await inspectPdf(source.blob);
    const outputs = await processPdf({ inputs: [source], operation: { type: "reorder", config: { order: "3,1,2" } } }, context());
    expect(await inspectPdf(outputs[0]!.blob)).toEqual([expected[2], expected[0], expected[1]]);
    const batch = await processPdf({ inputs: [source, await pdfFixture("other.pdf", [400])], operation: { type: "reorder", config: { order: "reverse" } } }, context());
    expect(await inspectPdf(batch[0]!.blob)).toEqual([...expected].reverse());
    expect((await inspectPdf(batch[1]!.blob))[0]!.width).toBe(400);
  });

  it("keeps all outputs with colliding names and rejects incomplete orders", async () => {
    const source = await pdfFixture("same.pdf", [100, 200]);
    const outputs = await processPdf({ inputs: [source, source], operation: { type: "split", config: { pagesPerFile: 1 } } }, context());
    expect(outputs.map(({ name }) => name)).toEqual(["same-page-1.pdf", "same-page-2.pdf", "same-page-1 (2).pdf", "same-page-2 (2).pdf"]);
    await expect(processPdf({ inputs: [source], operation: { type: "reorder", config: { order: "1" } } }, context())).rejects.toMatchObject({ code: "INVALID_CONFIG" });
  });

  it("rejects corrupt, empty-page, interactive and encrypted PDFs without using encryption bypass options", async () => {
    const corrupt = { name: "bad.pdf", blob: new Blob(["%PDF-1.7\nbad\n%%EOF"], { type: "application/pdf" }) };
    await expect(processPdf({ inputs: [corrupt], operation: { type: "merge", config: { filename: "x.pdf" } } }, context())).rejects.toMatchObject({ code: "INVALID_ARTIFACT" });
    const empty = await pdfFixture("empty.pdf", []);
    await expect(processPdf({ inputs: [empty], operation: { type: "merge", config: { filename: "x.pdf" } } }, context())).rejects.toMatchObject({ code: "RESOURCE_LIMIT" });

    const interactive = await PDFDocument.create();
    interactive.addPage();
    interactive.getForm().createTextField("name");
    const form = { name: "form.pdf", blob: new Blob([new Uint8Array(await interactive.save())], { type: "application/pdf" }) };
    await expect(processPdf({ inputs: [form], operation: { type: "merge", config: { filename: "x.pdf" } } }, context())).rejects.toThrow(/Interactive or signed/);

    // A marker-only test fixture exercises the library's refusal path; no decryption attempted.
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({}));
    const encrypted = { name: "encrypted.pdf", blob: new Blob([new Uint8Array(await doc.save())], { type: "application/pdf" }) };
    await expect(processPdf({ inputs: [encrypted], operation: { type: "merge", config: { filename: "x.pdf" } } }, context())).rejects.toThrow(/encrypted PDFs are not supported/);
  });

  it("enforces aggregate page and output limits", async () => {
    const large = await pdfFixture("large.pdf", Array.from({ length: 101 }, () => 100));
    await expect(processPdf({ inputs: [large], operation: { type: "merge", config: { filename: "x.pdf" } } }, context())).rejects.toThrow(/1–100/);
    const split = await pdfFixture("many.pdf", Array.from({ length: 51 }, () => 100));
    await expect(processPdf({ inputs: [split], operation: { type: "split", config: { pagesPerFile: 1 } } }, context())).rejects.toThrow(/50 output/);
  });

  it("respects cancellation before execution and between page groups", async () => {
    const input = await pdfFixture("x.pdf", [100, 200, 300]);
    const controller = new AbortController();
    controller.abort();
    await expect(processPdf({ inputs: [input], operation: { type: "merge", config: { filename: "x.pdf" } } }, { ...context(), signal: controller.signal })).rejects.toMatchObject({ code: "CANCELLED" });
    const during = new AbortController();
    await expect(processPdf({ inputs: [input], operation: { type: "split", config: { pagesPerFile: 1 } } }, {
      signal: during.signal, reportProgress() { during.abort(); },
    })).rejects.toMatchObject({ code: "CANCELLED" });
  });

  it("preflights image → PDF → reorder → ZIP using actual registered contracts", () => {
    const registry = createBrowserToolRegistry();
    const ids = ["images-to-pdf", "pdf-reorder", "create-zip"];
    const workflow = { version: 1, name: "PDF workflow", steps: ids.map((toolId, index) => ({ id: String(index), toolId, config: registry.get(toolId).createDefaultConfig() })) };
    expect(planWorkflow(workflow, registry, ["image"])).toHaveLength(3);
    expect(() => planWorkflow(workflow, registry, ["pdf"])).toThrow();
  });
});
