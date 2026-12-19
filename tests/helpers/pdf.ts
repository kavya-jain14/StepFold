import { PDFDocument, PDFName, PDFArray, PDFRawStream, decodePDFRawStream, degrees, rgb } from "pdf-lib";
import type { PdfInput } from "../../src/tools/pdf/config";

export async function pdfFixture(name: string, widths: readonly number[]): Promise<PdfInput> {
  const doc = await PDFDocument.create();
  doc.setTitle("Fixture metadata");
  for (const width of widths) {
    const page = doc.addPage([width, 400]);
    page.setCropBox(5, 10, width - 10, 380);
    page.setRotation(degrees(width === 200 ? 90 : 0));
    page.drawText(`Page ${width}`, { x: 15, y: 200, size: 12 });
    page.drawRectangle({ x: 10, y: 10, width: 20, height: 20, color: rgb(0.9, 0.1, 0.2) });
  }
  return { name, blob: new Blob([new Uint8Array(await doc.save({ addDefaultPage: false }))], { type: "application/pdf" }) };
}

export async function inspectPdf(blob: Blob) {
  const doc = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false });
  return doc.getPages().map((page) => {
    const raw = page.node.lookup(PDFName.of("Contents"));
    const streams = raw instanceof PDFArray ? raw.asArray().map((ref) => doc.context.lookup(ref)) : [raw];
    const contents = streams.map((stream) => stream instanceof PDFRawStream
      ? new TextDecoder().decode(decodePDFRawStream(stream).decode()) : "").join("\n");
    return { width: page.getWidth(), height: page.getHeight(), rotation: page.getRotation().angle, crop: page.getCropBox(), contents };
  });
}
