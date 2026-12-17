import { describe, expect, it } from "vitest";
import { assembleQuotationSections, type QuotationSection } from "../lib/quotations/assembly";
import { quotationPriceSnapshot, quotationTriggers } from "../lib/quotations/project";
import { emptyInput } from "../lib/rates";
import type { ProjectRecord } from "../lib/types";

describe("quotation section assembly", () => {
  it("includes linked body and appendix sections once and reports missing work", () => {
    const library: QuotationSection[] = [
      { id: "body", title: "Type 3", body: "Repair", images: ["diagram"], placement: "body", trigger: { kind: "repair", key: "type-3" } },
      { id: "appendix", title: "Repair detail", body: "Details", images: [], placement: "appendix", trigger: { kind: "repair", key: "type-3" } }
    ];
    const result = assembleQuotationSections([], library, [{ kind: "repair", key: "type-3" }, { kind: "repair", key: "type-3" }, { kind: "service", key: "grinding" }]);
    expect(result.sections.map((section) => section.id)).toEqual(["body", "appendix"]);
    expect(result.missing).toEqual([{ kind: "service", key: "grinding" }]);
    result.sections[0].images.push("new image");
    expect(library[0].images).toEqual(["diagram"]);
  });
});

describe("quotation project snapshot", () => {
  it("includes offered repair packages even when they are not selected", () => {
    const project = { inputs: { ...emptyInput, pricingMode: "selectable", workPackages: [{ id: "one", service: "Repairs", selected: false, repairs: { repairLines: [{ repairTypeCode: "Type 3" }, { repairTypeCode: "Type 3" }] } }] } } as unknown as ProjectRecord;
    expect(quotationTriggers(project)).toEqual([{ kind: "service", key: "Repairs" }, { kind: "repair", key: "Type 3" }]);
  });

  it("only exports proposal values, never budget or markup", () => {
    const project = { inputs: { ...emptyInput, quoteCurrency: "GBP", pricingMode: "selectable" }, calculations: { proposalTotal: 50, allOptionsProposalTotal: 120, budgetCost: 70, packageSummaries: [{ id: "one", code: "A", name: "Grinding", proposalTotal: 100, budgetCost: 60, budgetMarkup: 20 }] } } as unknown as ProjectRecord;
    expect(quotationPriceSnapshot(project)).toEqual({ currency: "GBP", total: 120, options: [{ id: "one", code: "A", name: "Grinding", proposalTotal: 100 }], shared: 0, rates: [] });
    expect(JSON.stringify(quotationPriceSnapshot(project))).not.toContain("budget");
  });
});
