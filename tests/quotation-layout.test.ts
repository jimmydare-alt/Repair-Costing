import { readFile, writeFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { boundCoverItem, coverItem, standardCover } from "../lib/quotations/cover";
import { matchingTemplates, mergeQuotationCosting, quotationContents, quotationDocument, quotationDraft, recommendedTemplate, starterTemplates, type Draft, type Entry, type Template } from "../lib/quotations/model";
import { renderQuotationPdf, renderQuotationWord } from "../lib/quotations/render";
import { emptyInput } from "../lib/rates";
import { defaultQuotationBrand, quotationBrandGroup } from "../lib/quotations/branding";
import { defaultCompanies } from "../lib/company";
import { quotationScopeQuantities } from "../lib/quotations/project";
import type { ProjectRecord } from "../lib/types";

const draft: Draft = {
  layout: "proposal", title: "Joint Repair Proposal", contact: "", clientAddress: "", date: "2026-12-18",
  brand: { name: "CoGri Group", colour: "#b91c1c", logo: "" },
  source: { id: "p", reference: "FS.26.6242", revision: "A", client: "Example", location: "Warehouse" },
  templateName: "Repairs", price: { currency: "GBP", total: 1300, shared: 100, rates: [], options: [
    { id: "a", code: "A", name: "Joint repairs", proposalTotal: 800, basis: "fixed" },
    { id: "b", code: "B", name: "Corrective grinding", proposalTotal: 400, basis: "day_rate", days: 2 }
  ] },
  priceDisplay: "both", showRates: true, fields: [], missing: [], originals: [],
  sections: [{ id: "repair", title: "Type 3", body: "Repair the damaged arrises.", images: [], placement: "body", packageId: "a", trigger: { kind: "repair", key: "Type 3" } }]
};

async function examplePdf(pages: number) {
  const document = await PDFDocument.create();
  for (let i = 0; i < pages; i++) document.addPage([595.28, 841.89]).drawText(`Example artwork ${i + 1}`, { x: 45, y: 680 });
  return document.saveAsBase64({ dataUri: true });
}

describe("document-first quotations", () => {
  it("uses the supplied letterhead on the first AutoStore page with saved quantities and no defunct prompts", async () => {
    const company = { ...defaultCompanies[0], name: "CoGri Group" };
    const project = {
      id: "survey-fixture", inputs: { ...emptyInput, costingModule: "survey", projectReference: "FS.26.TEST", revision: "B",
        client: "Example Client Ltd", location: "Example Warehouse, Co. Mayo", quoteCurrency: "EUR",
        survey: { surveyType: "AutoStore", autoStoreArea: 688, fminRuns: 999, surveyorSupply: "In-house", surveyReport: true } },
      calculations: { proposalTotal: 3187.25, siteDays: 2, survey: { totalDaysOnSite: 2, roundTrips: 1, travelDaysPerPerson: 1 } }
    } as unknown as ProjectRecord;
    const legacy: Entry<Template> = { id: "autostore", name: "AutoStore Survey Proposal", content: {
      applicability: "survey", layout: "letter", includeLibrary: false,
      prompts: ["Survey area and boundaries", "Reporting and deliverables", "Visit, travel and induction allowances"].map((label) => ({ id: label, label, required: true })),
      sections: [
        { id: "scope", title: "Survey scope and acceptance limits", body: "Further to your request, please find our quotation for carrying out a survey of the agreed AutoStore floor area and checking it for compliance with the following limits.\n\nThe survey will assess the agreed AutoStore tolerances.", placement: "body", images: [] },
        { id: "method", title: "Properties A & B", body: "The survey will use a nominal 500 mm grid. Readings will be used to check short-range flatness and overall level.", placement: "body", images: [] },
        { id: "access", title: "Site access and information required", body: "Provide clear access to the survey area.", placement: "body", images: [] }
      ]
    } };
    const asset = async (extension: string, type: string, base = "letterhead") =>
      `data:${type};base64,${(await readFile(`public/face-consultants-${base}.${extension}`)).toString("base64")}`;
    const brand = { ...defaultQuotationBrand(company, "survey-qa"), logo: await asset("png", "image/png"), footerImage: await asset("png", "image/png", "letter-footer") };
    const letter = { ...quotationDraft(project, company, "", legacy, [], brand), contact: "Example Contact", date: "2026-12-18",
      firstPageBackground: { background: await asset("pdf", "application/pdf") } };
    expect(recommendedTemplate([...starterTemplates, legacy], project)?.id).toBe("autostore");
    expect(letter.fields).toEqual([]);
    expect(letter.sections[0].body).toBe("The survey will assess the agreed AutoStore tolerances.");
    expect(letter.brand.name).toBe("FACE Consultants Ltd");
    expect(defaultQuotationBrand(company, quotationBrandGroup("qa")).name).toBe("FACE Consultants Ltd");
    expect(defaultQuotationBrand(company, quotationBrandGroup("remedial")).name).toBe("CoGri Group");
    const content = quotationDocument(letter);
    expect(content).toContainEqual({ kind: "text", text: "Dear Example Contact," });
    expect(content.some((block) => "text" in block && block.text.includes("688 m² at Example Warehouse"))).toBe(true);
    expect(content).toContainEqual({ kind: "page", text: "Cost" });
    expect(content.findIndex((block) => "text" in block && block.text === "Site access and information required")).toBeGreaterThan(content.findIndex((block) => block.kind === "page"));
    expect(JSON.stringify(content)).toContain("€3,187.25");
    expect(JSON.stringify(content)).not.toContain("999");
    expect(JSON.stringify(content)).not.toContain("error plans");
    const dayRateText = JSON.stringify(quotationDocument({ ...letter, surveyLetter: { ...letter.surveyLetter!, dayRate: true } }));
    expect(dayRateText).toContain("estimated price");
    expect(dayRateText).not.toContain("The cost to carry out the above survey works will be");
    const pdf = await renderQuotationPdf(letter);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(2);
    expect((await renderQuotationWord(letter)).subarray(0, 2).toString()).toBe("PK");
    if (process.env.QUOTATION_LETTER_PROOF) await writeFile(process.env.QUOTATION_LETTER_PROOF, pdf);
  });
  it("exports only the selected measurement types and labels length in metres", () => {
    const project = { inputs: { ...emptyInput, costingModule: "survey", survey: { surveyType: "Exotec", autoStoreArea: 999, exotecArea: 560, exotecRuns: 203.5 } },
      calculations: { proposalTotal: 1500 } } as unknown as ProjectRecord;
    expect(quotationScopeQuantities(project)).toEqual([
      { label: "Exotec survey length", quantity: 203.5, unit: "m" }, { label: "Exotec survey area", quantity: 560, unit: "m²" }
    ]);
  });
  it("uses a specific active template for the costing, without hiding manual alternatives", () => {
    const project = { inputs: { ...emptyInput, includeRepairs: true, repairs: { ...emptyInput.repairs, enabled: true, repairLines: [{ repairTypeCode: "Type 3" }] } } } as ProjectRecord;
    const template: Entry<Template> = { ...starterTemplates[1], id: "type3", name: "Type 3 special", content: { ...starterTemplates[1].content, match: [{ kind: "repair", key: "Type 3" }] } };
    const options = [...starterTemplates, template];
    expect(recommendedTemplate(options, project)?.id).toBe("type3");
    expect(matchingTemplates(options, project).some(({ id }) => id === "remedial-proposal")).toBe(true);
    expect(recommendedTemplate([...starterTemplates, { ...template, content: { ...template.content, deleted: true } }], project)?.id).toBe("remedial-proposal");
    expect(recommendedTemplate([...starterTemplates, { ...template, content: { ...template.content, match: [{ kind: "repair", key: "Type 1" }] } }], project)?.id).toBe("remedial-proposal");
  });
  it("reconciles an updated costing without overwriting customised wording", () => {
    const original = draft.sections[0];
    const previous = { ...draft, originals: [original], sections: [{ ...original, body: "Site-specific method" }] };
    const latest = { ...draft, source: { ...draft.source, revision: "B" }, price: { ...draft.price, total: 1500 }, sections: [{ ...original, id: "replacement-library-entry", body: "New library wording" }] };
    const next = mergeQuotationCosting(previous, latest);
    expect(next.sections[0].body).toBe("Site-specific method");
    expect(next.sections).toHaveLength(1);
    expect(next.source.revision).toBe("B");
    expect(next.price.total).toBe(1500);
    expect(previous.price.total).toBe(1300);
  });
  it("keeps a short survey letter short, and carries schedule and attachments into the longer proposal", async () => {
    const survey = { ...draft, layout: "letter" as const, title: "AutoStore Survey Proposal", price: { ...draft.price, options: [] } };
    expect((await PDFDocument.load(await renderQuotationPdf(survey))).getPageCount()).toBe(1);
    const proposal = { ...draft, cover: { ...standardCover, background: await examplePdf(1) }, contentsPage: true,
      appendices: [{ id: "a", title: "Site survey", pdf: await examplePdf(2) }] };
    const pdf = await PDFDocument.load(await renderQuotationPdf(proposal));
    expect(pdf.getPageCount()).toBe(5);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28);
    expect(quotationContents(proposal)).toContain("Site survey");
    const lines = quotationDocument(proposal).filter((block) => block.kind === "price");
    expect(lines).toContainEqual({ kind: "price", label: "B. Corrective grinding (estimate for 2 site days)", text: "£400.00" });
    expect(lines.filter(({ label }) => label.includes("Shared"))).toHaveLength(1);
  });
  it("uses the same phase label in the scope and fixed pricing without exposing an internal calculation", () => {
    const phased: Draft = { ...draft, packagePresentation: "phases", packageLabels: { a: "Phase 1: Initial survey visit" },
      scopeQuantities: [{ label: "Survey area", unit: "m²", quantity: 2450, packageId: "a" }], showScopeQuantities: true };
    const blocks = quotationDocument(phased);
    expect(blocks).toContainEqual({ kind: "heading", text: "Phase 1: Initial survey visit" });
    expect(blocks).toContainEqual({ kind: "price", label: "Phase 1: Initial survey visit: Survey area", text: "2,450 m²" });
    expect(blocks).toContainEqual({ kind: "price", label: "Phase 1: Initial survey visit", text: "£800.00" });
    expect(blocks).toContainEqual({ kind: "price", label: "Total for all phases", text: "£1,300.00" });
    expect(JSON.stringify(blocks)).not.toMatch(/budget|markup/i);
  });
  it("reports non-fitting cover text and rejects a multi-page cover", async () => {
    const box = coverItem("title", "title", { width: 75, height: 20, size: 30 });
    expect(boundCoverItem({ ...box, x: -40, y: 1000 }).x).toBe(0);
    await expect(renderQuotationPdf({ ...draft, title: "A very long title that cannot fit", cover: { items: [box] } })).rejects.toThrow(/does not fit/);
    await expect(renderQuotationPdf({ ...draft, cover: { items: [], background: await examplePdf(2) } })).rejects.toThrow(/one page/);
  });
});
