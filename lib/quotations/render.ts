import PDFDocument from "pdfkit";
import { PDFDocument as EditablePdf } from "pdf-lib";
import { AlignmentType, Document, Footer, Header, HeadingLevel, ImageRun, Packer, PageNumber, Paragraph, TextRun, TabStopType, Table, TableRow, TableCell, WidthType } from "docx";
import { cleanColour, isQuotationImage, quotationContents, quotationCoverValues, quotationDocument, type Draft } from "./model";
import { A4_HEIGHT, A4_WIDTH, boundCoverItem, coverLabels, coverValue, coverValueIsImage, isAppendixPdf, isCoverPdf, MAX_APPENDIX_PAGES, MAX_COVER_FIELDS } from "./cover";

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
  const date = new Date(draft.date);
  const stamp = Number.isFinite(date.getTime()) ? date : new Date(0);
  const letter = Boolean(draft.surveyLetter);
  const letterBackground = draft.layout === "letter" && draft.firstPageBackground?.background;
  const left = letter ? 72 : 54;
  const pdf = new PDFDocument({ size: "A4", margins: { top: letterBackground ? 116 : letter ? 104 : 94, bottom: letterBackground ? 145 : letter ? 140 : 60, left, right: letter || letterBackground ? 90 : 54 }, bufferPages: true, info: { Title: draft.title, Author: draft.brand.name, CreationDate: stamp, ModDate: stamp } });
  if (letter || letterBackground) pdf.on("pageAdded", () => {
    pdf.page.margins.top = letter ? 72 : 94;
    pdf.page.margins.bottom = 60;
    pdf.y = pdf.page.margins.top;
  });
  const result = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("error", reject);
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
  });
  const brand = cleanColour(draft.brand.colour);
  const width = pdf.page.width - left - pdf.page.margins.right;
  const logo = raster(draft.brand.logo);
  const footer = raster(draft.brand.footerImage ?? "");
  const heading = (value: string, size: number) => {
    if (pdf.y + (letter ? 34 : 52) > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
    pdf.fillColor(letter ? "#202020" : brand).font("Helvetica-Bold").fontSize(letter ? 10.5 : size).text(value, left, pdf.y, { width, underline: letter }).moveDown(0.35);
  };
  const paragraph = (value: string) => pdf.fillColor(letter ? "#202020" : "#263041").font("Helvetica").fontSize(10.5).text(value, left, pdf.y, { width, lineGap: letter ? 1.5 : 3 }).moveDown(letter ? 0.62 : 0.8);
  const blocks = quotationDocument(draft);
  if (draft.cover) {
    if (!Array.isArray(draft.cover.items) || draft.cover.items.length > MAX_COVER_FIELDS) throw new Error("Too many cover fields.");
    const values = quotationCoverValues(draft);
    pdf.page.margins.bottom = 0;
    pdf.save().rect(0, 0, 1, 1).fillOpacity(0).fill().restore();
    for (const input of draft.cover.items) {
      const box = boundCoverItem(input);
      const value = coverValue(box, values);
      if (!value) continue;
      if (coverValueIsImage(box.field)) {
        const picture = raster(value);
        if (!picture) throw new Error("A cover image could not be read.");
        pdf.image(picture.data, box.x, box.y, { fit: [box.width, box.height], align: box.align === "left" ? undefined : box.align });
      } else {
        const opts = { width: box.width, align: box.align, lineGap: 2 };
        pdf.font(box.bold ? "Helvetica-Bold" : "Helvetica").fillColor(cleanColour(box.colour)).fontSize(box.size);
        if (pdf.heightOfString(value, opts) > box.height) throw new Error(`${coverLabels[box.field] ?? "Cover text"} does not fit its cover box. Increase the box or reduce the text size.`);
        pdf.text(value, box.x, box.y, { ...opts, height: box.height });
      }
    }
    pdf.addPage();
    if (draft.contentsPage) {
      heading("Contents", 23);
      for (const item of quotationContents(draft, blocks)) paragraph(item);
      pdf.addPage();
    }
    heading("Proposal details", 23);
  } else if (!letter) heading(draft.title, draft.layout === "proposal" ? 29 : 23);
  for (const block of blocks) {
    if ("url" in block) {
      const image = raster(block.url);
      if (!image) throw new Error("An image could not be read. Replace it in the quotation before exporting.");
      const scale = Math.min(width / image.width, 230 / image.height);
      const h = image.height * scale;
      if (pdf.y + h > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
      pdf.image(image.data, left, pdf.y, { width: image.width * scale, height: h });
      pdf.y += h + 14;
    } else if (block.kind === "side-by-side") {
      const image = raster(block.picture);
      if (!image) throw new Error("A section image could not be read.");
      const column = width * 0.53;
      const scale = Math.min((width - column - 18) / image.width, 200 / image.height);
      const opts = { width: column, lineGap: 3 };
      pdf.fillColor("#263041").font("Helvetica").fontSize(10.5);
      const h = Math.max(image.height * scale, pdf.heightOfString(block.text, opts));
      if (h > 340) {
        paragraph(block.text);
        if (pdf.y + image.height * scale > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
        pdf.image(image.data, left, pdf.y, { width: image.width * scale });
        pdf.y += image.height * scale + 14;
      } else {
        if (pdf.y + h > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
        const y = pdf.y;
        pdf.image(image.data, left + column + 18, y, { width: image.width * scale });
        pdf.text(block.text, left, y, opts);
        pdf.y = y + h + 14;
      }
    } else if (block.kind === "page") {
      pdf.addPage();
      heading(block.text, 20);
    } else if (block.kind === "heading") heading(block.text, 14);
    else if ("label" in block) {
      const labelWidth = width - 113;
      pdf.font("Helvetica").fontSize(10.5);
      const height = Math.max(18, pdf.heightOfString(block.label, { width: labelWidth }) + 8);
      if (pdf.y + height > pdf.page.height - pdf.page.margins.bottom) pdf.addPage();
      const y = pdf.y;
      pdf.fillColor("#263041").text(block.label, left, y, { width: labelWidth });
      pdf.font("Helvetica-Bold").text(block.text, left + labelWidth + 8, y, { width: 105, align: "right" });
      pdf.moveTo(left, y + height - 3).lineTo(left + width, y + height - 3).strokeColor("#dde1e6").lineWidth(0.5).stroke();
      pdf.x = left; pdf.y = y + height + 5;
    }
    else paragraph(block.text);
  }
  const pages = pdf.bufferedPageRange();
  for (let index = 0; index < pages.count; index++) {
    pdf.switchToPage(pages.start + index);
    if (draft.cover && index === 0) continue;
    if (letterBackground && index === 0) continue;
    if (letter) {
      if (index !== 0) continue;
      if (logo) pdf.image(logo.data, 52, 23, { fit: [233, 68] });
      else pdf.font("Helvetica-Bold").fontSize(14).fillColor(brand).text(draft.brand.name, left, 42, { lineBreak: false });
      if (footer) pdf.image(footer.data, 14, pdf.page.height - 217, { fit: [pdf.page.width - 28, 217] });
      if (draft.brand.footer?.trim()) {
        pdf.page.margins.bottom = 0;
        pdf.font("Helvetica").fontSize(8).fillColor("#526075").text(draft.brand.footer.replace(/\s+/g, " "), left, pdf.page.height - 32, { width, ellipsis: true, lineBreak: false });
      }
      continue;
    }
    if (logo) pdf.image(logo.data, 54, 28, { fit: [118, 41] });
    pdf.font("Helvetica-Bold").fontSize(9).fillColor("#263041").text(draft.brand.name, 184, 45, { width: pdf.page.width - 238, align: "right", lineBreak: false });
    pdf.moveTo(54, 77).lineTo(pdf.page.width - 54, 77).strokeColor(brand).lineWidth(1).stroke();
    pdf.moveTo(54, pdf.page.height - 54).lineTo(pdf.page.width - 54, pdf.page.height - 54).strokeColor("#dde1e6").stroke();
    // Let the footer occupy the reserved margin without triggering another page.
    const bottom = pdf.page.margins.bottom;
    pdf.page.margins.bottom = 0;
    const footerText = draft.brand.footer?.trim().replace(/\s+/g, " ") || `${draft.source.reference}  |  Costing revision ${draft.source.revision}`;
    pdf.font("Helvetica").fontSize(8).fillColor("#526075").text(footerText, 54, pdf.page.height - 42, { width: width - 58, ellipsis: true, lineBreak: false });
    pdf.text(String(index + 1), pdf.page.width - 106, pdf.page.height - 42, { width: 52, align: "right", lineBreak: false });
    pdf.page.margins.bottom = bottom;
  }
  pdf.end();
  const bytes = await result;
  const pageBackground = draft.cover?.background || letterBackground;
  if (!pageBackground && !draft.appendices?.length) return bytes;
  const document = await EditablePdf.load(bytes, { updateMetadata: false });
  const loadAttachment = async (data: string, cover = false) => {
    if (!(cover ? isCoverPdf(data) : isAppendixPdf(data))) throw new Error("Choose a supported PDF within the upload limit.");
    return EditablePdf.load(data, { updateMetadata: false });
  };
  if (pageBackground) {
    const background = await loadAttachment(pageBackground, true);
    if (background.getPageCount() !== 1) throw new Error("The cover background must be one page.");
    const [front] = await document.embedPdf(await EditablePdf.load(bytes), [0]);
    const page = document.insertPage(0, [A4_WIDTH, A4_HEIGHT]);
    const original = background.getPage(0), bounds = original.getCropBox();
    if (original.getRotation().angle !== 0) throw new Error("Save the cover as an upright PDF without page rotation before uploading.");
    if (bounds.width < 1 || bounds.height < 1 || bounds.width > 3500 || bounds.height > 3500) throw new Error("Unsupported cover page size.");
    if (original.node.Contents()) {
      const back = await document.embedPage(original, { left: bounds.x, bottom: bounds.y, right: bounds.x + bounds.width, top: bounds.y + bounds.height });
      page.drawPage(back, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
    }
    page.drawPage(front, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
    document.removePage(1);
  }
  let attachedPages = 0;
  for (const appendix of draft.appendices ?? []) {
    const source = await loadAttachment(appendix.pdf);
    attachedPages += source.getPageCount();
    if (attachedPages > MAX_APPENDIX_PAGES) throw new Error("The quotation has too many PDF appendix pages.");
    for (const [index, original] of source.getPages().entries()) {
      if (original.getWidth() > 3500 || original.getHeight() > 3500 || original.getWidth() < 1 || original.getHeight() < 1) throw new Error("A PDF appendix contains an unsupported page size.");
      const page = document.addPage([original.getWidth(), original.getHeight()]);
      if (original.node.Contents()) {
        const [embedded] = await document.embedPdf(source, [index]);
        page.drawPage(embedded, { x: 0, y: 0 });
      }
      page.setRotation(original.getRotation());
    }
  }
  return Buffer.from(await document.save());
}

export async function renderQuotationWord(draft: Draft): Promise<Buffer> {
  const letter = Boolean(draft.surveyLetter);
  const colour = cleanColour(draft.brand.colour).slice(1);
  const logo = raster(draft.brand.logo);
  const footer = raster(draft.brand.footerImage ?? "");
  const imageRun = (image: NonNullable<ReturnType<typeof raster>>, maxWidth: number, maxHeight: number) => {
    const scale = Math.min(maxWidth / image.width, maxHeight / image.height, 1);
    return new ImageRun({ data: image.data, type: image.type, transformation: { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) } });
  };
  const children: Array<Paragraph | Table> = letter ? [] : [new Paragraph({ heading: HeadingLevel.TITLE, text: draft.title })];
  if (draft.cover) {
    const values = quotationCoverValues(draft);
    for (const item of [...draft.cover.items].sort((a, b) => a.y - b.y)) {
      const value = coverValue(item, values);
      if (!value || item.field === "title" || item.field === "logo") continue;
      const picture = coverValueIsImage(item.field) ? raster(value) : null;
      if (picture) children.push(new Paragraph({ children: [imageRun(picture, 500, 220)] }));
      else if (!coverValueIsImage(item.field)) children.push(new Paragraph({ text: value }));
    }
    if (draft.contentsPage) {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, text: "Contents" }));
      for (const title of quotationContents(draft)) children.push(new Paragraph({ text: title }));
    }
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, text: "Proposal details" }));
  }
  for (const block of quotationDocument(draft)) {
    if ("url" in block) {
      const image = raster(block.url);
      if (!image) throw new Error("An image could not be read. Replace it in the quotation before exporting.");
      children.push(new Paragraph({ children: [imageRun(image, 595, 290)], spacing: { after: 160 } }));
    } else if (block.kind === "side-by-side") {
      const image = raster(block.picture);
      if (!image) throw new Error("A section image could not be read.");
      children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: [
        new TableCell({ children: block.text.split("\n").map((text) => new Paragraph({ text })) }),
        new TableCell({ children: [new Paragraph({ children: [imageRun(image, 235, 250)] })] })
      ] })] }));
    } else if (block.kind === "page" || block.kind === "heading") {
      children.push(new Paragraph({ heading: letter ? undefined : HeadingLevel.HEADING_1, keepNext: true, pageBreakBefore: block.kind === "page", spacing: letter ? { before: 120, after: 70 } : undefined,
        children: [new TextRun({ text: block.text, color: letter ? "202020" : colour, bold: letter, underline: letter ? {} : undefined })] }));
    } else if ("label" in block) {
      children.push(new Paragraph({ children: [new TextRun(`${block.label}: `), new TextRun({ text: block.text, bold: true })], spacing: { after: 90 } }));
    } else {
      for (const line of block.text.split("\n")) children.push(new Paragraph({ text: line, spacing: { after: 95 } }));
    }
  }
  if (draft.appendices?.length) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, text: "Separate PDF appendices" }));
    for (const appendix of draft.appendices) children.push(new Paragraph({ text: appendix.title }));
  }
  const document = new Document({
    title: draft.title, creator: draft.brand.name,
    styles: { default: { document: { run: { font: letter ? "Arial" : "Calibri", size: letter ? 21 : 22, color: "263041" } } } },
    sections: [{
      properties: { titlePage: letter, page: { size: { width: 11906, height: 16838 }, margin: { top: letter ? 2250 : 1670, right: letter ? 1800 : 1080, bottom: letter && footer ? 2700 : 1120, left: letter ? 1440 : 1080 } } },
      headers: letter ? { first: new Header({ children: [new Paragraph({
        children: logo ? [imageRun(logo, 300, 75)] : [new TextRun({ text: draft.brand.name, bold: true, color: colour })]
      })] }) } : { default: new Header({ children: [new Paragraph({
        children: [...(logo ? [imageRun(logo, 128, 45)] : []), new TextRun({ text: `${logo ? "\t" : ""}${draft.brand.name}`, bold: true, color: colour })],
        tabStops: [{ type: TabStopType.RIGHT, position: 9746 }]
      })] }) },
      footers: letter ? { first: new Footer({ children: [
        ...(footer ? [new Paragraph({ children: [imageRun(footer, 565, 145)] })] : []),
        new Paragraph({ text: draft.brand.footer ?? "" })
      ] }) } : { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun(draft.brand.footer?.trim() || `${draft.source.reference} | Page `), ...(!draft.brand.footer?.trim() ? [new TextRun({ children: [PageNumber.CURRENT] })] : [])] })] }) },
      children
    }]
  });
  return Packer.toBuffer(document);
}
