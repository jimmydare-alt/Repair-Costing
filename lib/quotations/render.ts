import PDFDocument from "pdfkit";
import { AlignmentType, Document, Footer, Header, HeadingLevel, ImageRun, Packer, PageNumber, Paragraph, TextRun, TabStopType } from "docx";
import { cleanColour, isQuotationImage, quotationDocument, type Draft } from "./model";

function raster(url: string) {
  if (!isQuotationImage(url)) return null;
  const png = url.startsWith("data:image/png;");
  const data = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  if (png) {
    if (data.length < 24 || data.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
    return boundedImage(data, "png", data.readUInt32BE(16), data.readUInt32BE(20));
  }
  if (data.length < 4 || data.readUInt16BE() !== 0xffd8) return null;
  for (let i = 2; i + 8 < data.length;) {
    if (data[i] !== 0xff) break;
    const marker = data[i + 1];
    const length = data.readUInt16BE(i + 2);
    if (length < 2 || i + 2 + length > data.length) break;
    if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) return boundedImage(data, "jpg", data.readUInt16BE(i + 7), data.readUInt16BE(i + 5));
    i += 2 + length;
  }
  return null;
}

function boundedImage(data: Buffer, type: "png" | "jpg", width: number, height: number) {
  return width >= 1 && height >= 1 && width <= 2400 && height <= 2400 ? { data, type, width, height } : null;
}

export async function renderQuotationPdf(draft: Draft): Promise<Buffer> {
  const pdf = new PDFDocument({ size: "A4", margins: { top: 94, bottom: 60, left: 54, right: 54 }, bufferPages: true, info: { Title: draft.title, Author: draft.brand.name } });
  const result = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("error", reject);
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
  });
  const brand = cleanColour(draft.brand.colour);
  const width = pdf.page.width - 108;
  const logo = raster(draft.brand.logo);
  const heading = (value: string, size: number) => {
    if (pdf.y + 52 > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
    pdf.fillColor(brand).font("Helvetica-Bold").fontSize(size).text(value, { width }).moveDown(0.35);
  };
  const paragraph = (value: string) => pdf.fillColor("#263041").font("Helvetica").fontSize(10.5).text(value, { width, lineGap: 3 }).moveDown(0.8);
  heading(draft.title, draft.layout === "proposal" ? 29 : 23);
  for (const block of quotationDocument(draft)) {
    if ("url" in block) {
      const image = raster(block.url);
      if (!image) throw new Error("An image could not be read. Replace it in the quotation before exporting.");
      const scale = Math.min(width / image.width, 230 / image.height);
      const h = image.height * scale;
      if (pdf.y + h > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
      pdf.image(image.data, 54, pdf.y, { width: image.width * scale, height: h });
      pdf.y += h + 14;
    } else if (block.kind === "page") {
      pdf.addPage();
      heading(block.text, 20);
    } else if (block.kind === "heading") heading(block.text, 14);
    else if ("label" in block) paragraph(`${block.label}: ${block.text}`);
    else paragraph(block.text);
  }
  const pages = pdf.bufferedPageRange();
  for (let index = 0; index < pages.count; index++) {
    pdf.switchToPage(pages.start + index);
    if (logo) pdf.image(logo.data, 54, 28, { fit: [118, 41] });
    pdf.font("Helvetica-Bold").fontSize(9).fillColor("#263041").text(draft.brand.name, 184, 45, { width: pdf.page.width - 238, align: "right", lineBreak: false });
    pdf.moveTo(54, 77).lineTo(pdf.page.width - 54, 77).strokeColor(brand).lineWidth(1).stroke();
    pdf.moveTo(54, pdf.page.height - 54).lineTo(pdf.page.width - 54, pdf.page.height - 54).strokeColor("#dde1e6").stroke();
    // Let the footer occupy the reserved margin without triggering another page.
    const bottom = pdf.page.margins.bottom;
    pdf.page.margins.bottom = 0;
    pdf.font("Helvetica").fontSize(8).fillColor("#526075").text(`${draft.source.reference}  |  Costing revision ${draft.source.revision}`, 54, pdf.page.height - 42, { width: width - 58, ellipsis: true, lineBreak: false });
    pdf.text(`${index + 1} / ${pages.count}`, pdf.page.width - 106, pdf.page.height - 42, { width: 52, align: "right", lineBreak: false });
    pdf.page.margins.bottom = bottom;
  }
  pdf.end();
  return result;
}

export async function renderQuotationWord(draft: Draft): Promise<Buffer> {
  const colour = cleanColour(draft.brand.colour).slice(1);
  const logo = raster(draft.brand.logo);
  const imageRun = (image: NonNullable<ReturnType<typeof raster>>, maxWidth: number, maxHeight: number) => {
    const scale = Math.min(maxWidth / image.width, maxHeight / image.height, 1);
    return new ImageRun({ data: image.data, type: image.type, transformation: { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) } });
  };
  const children: Paragraph[] = [new Paragraph({ heading: HeadingLevel.TITLE, text: draft.title })];
  for (const block of quotationDocument(draft)) {
    if ("url" in block) {
      const image = raster(block.url);
      if (!image) throw new Error("An image could not be read. Replace it in the quotation before exporting.");
      children.push(new Paragraph({ children: [imageRun(image, 595, 290)], spacing: { after: 160 } }));
    } else if (block.kind === "page" || block.kind === "heading") {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: block.kind === "page", children: [new TextRun({ text: block.text, color: colour })] }));
    } else if ("label" in block) {
      children.push(new Paragraph({ children: [new TextRun(`${block.label}: `), new TextRun({ text: block.text, bold: true })], spacing: { after: 90 } }));
    } else {
      for (const line of block.text.split("\n")) children.push(new Paragraph({ text: line, spacing: { after: 95 } }));
    }
  }
  const document = new Document({
    title: draft.title, creator: draft.brand.name,
    styles: { default: { document: { run: { font: "Calibri", size: 22, color: "263041" } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1670, right: 1080, bottom: 1120, left: 1080 } } },
      headers: { default: new Header({ children: [new Paragraph({
        children: [...(logo ? [imageRun(logo, 128, 45)] : []), new TextRun({ text: `${logo ? "\t" : ""}${draft.brand.name}`, bold: true, color: colour })],
        tabStops: [{ type: TabStopType.RIGHT, position: 9746 }]
      })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun(`${draft.source.reference} | Page `), new TextRun({ children: [PageNumber.CURRENT] })] })] }) },
      children
    }]
  });
  return Packer.toBuffer(document);
}
