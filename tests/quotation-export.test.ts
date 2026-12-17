import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isQuotationImage, quotationDocument, validateQuotation, type Draft } from "../lib/quotations/model";
import { renderQuotationPdf, renderQuotationWord } from "../lib/quotations/render";

const logo = `data:image/png;base64,${readFileSync(new URL("../public/cogri-group-logo.png", import.meta.url)).toString("base64")}`;
const draft: Draft = {
  layout: "proposal", title: "Floor remediation proposal", contact: "Project lead", clientAddress: "", date: "2026-12-17",
  brand: { name: "CoGri Group", colour: "#b91c1c", logo },
  source: { id: "project", reference: "Q-101", revision: "B", client: "Sample client", location: "Sample site" },
  templateName: "Remedial works proposal", priceDisplay: "both", showRates: true,
  price: { currency: "GBP", total: 1200, shared: 100, options: [{ id: "option", code: "A", name: "Joint repair", proposalTotal: 1100 }], rates: [{ name: "Grinding", daily: 420, mobilisation: 50, standDown: 65 }] },
  sections: [
    { id: "body", title: "Joint repair", body: "Repair the damaged joint edges and reinstate the joint seal.", images: [logo], placement: "body", packageId: "option" },
    { id: "appendix", title: "Working assumptions", body: "The work area will be available at the agreed times.", images: [], placement: "appendix" }
  ], originals: [], missing: [], fields: [{ id: "scope", label: "Site access", value: "Agree with client", required: true }]
};

describe("quotation documents", () => {
  it("uses the same client content for PDF, Word and browser preview", async () => {
    const blocks = quotationDocument(draft);
    expect(blocks).toContainEqual({ kind: "price", label: "Shared project costs (charged once)", text: "£100.00" });
    expect(blocks).toContainEqual({ kind: "price", label: "Total for all listed works", text: "£1,200.00" });
    expect(blocks).toContainEqual({ kind: "image", url: logo });
    const pdf = await renderQuotationPdf(draft);
    const word = await renderQuotationWord(draft);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(3);
    expect(word.subarray(0, 2).toString()).toBe("PK");
    expect(word.includes(Buffer.from("word/document.xml"))).toBe(true);
    expect(word.includes(Buffer.from("word/media/"))).toBe(true);
  });

  it("omits unselected pricing details and rejects unsafe image formats", () => {
    expect(quotationDocument({ ...draft, priceDisplay: "total", showRates: false }).filter(({ kind }) => kind === "price")).toHaveLength(1);
    expect(validateQuotation({ ...draft, fields: [{ id: "scope", label: "Site access", value: " ", required: true }] })).toMatch(/required/);
    expect(isQuotationImage("https://example.test/kit.png")).toBe(false);
    expect(isQuotationImage("data:image/svg+xml;base64,PHN2Zy8+")).toBe(false);
  });
});
