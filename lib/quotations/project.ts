import type { ProjectRecord } from "../types";
import type { QuotationTrigger } from "./assembly";

/** Use offered work, not the later client selection, when drafting a quotation. */
export function quotationTriggers(project: ProjectRecord): QuotationTrigger[] {
  const input = project.inputs;
  const triggers: QuotationTrigger[] = [];
  const addService = (key: string) => triggers.push({ kind: "service", key });
  if (input.pricingMode === "selectable") {
    for (const item of input.workPackages ?? []) {
      addService(item.service);
      if (item.service === "Repairs") for (const line of item.repairs?.repairLines ?? []) if (line.repairTypeCode.trim()) triggers.push({ kind: "repair", key: line.repairTypeCode });
    }
  } else {
    if (input.includeGrinding && input.grinding.enabled) addService("Grinding");
    if (input.includeScreeding && input.screeding.enabled) addService("Screeding");
    if (input.includeRepairs && input.repairs.enabled) {
      addService("Repairs");
      for (const line of input.repairs.repairLines) if (line.repairTypeCode.trim()) triggers.push({ kind: "repair", key: line.repairTypeCode });
    }
  }
  if (input.survey && (input.costingModule === "survey" || (input.costingModule === "qa" && input.qa?.surveyIncluded))) {
    triggers.push({ kind: "survey", key: input.survey.surveyType });
    // Historical costing revisions can predate the additional survey tests field.
    const tests = Array.isArray(input.survey.selectedTests) ? input.survey.selectedTests : [];
    for (const test of tests) {
      if (typeof test?.testId === "string" && test.testId.trim()) triggers.push({ kind: "test", key: test.testId });
    }
  }
  if (input.costingModule === "qa") {
    if (input.qa?.designReviewIncluded) addService("Design Review");
    if (input.qa?.siteSupervisionIncluded) addService("Site Supervision");
  }
  return [...new Map(triggers.map((trigger) => [`${trigger.kind}:${trigger.key}`, trigger])).values()];
}

/** Only explicitly selected client-facing fields are allowed into a quotation snapshot. */
export function quotationPriceSnapshot(project: ProjectRecord) {
  const calculations = project.calculations;
  const options = (calculations.packageSummaries ?? []).map(({ id, code, name, proposalTotal }) => ({ id, code, name, proposalTotal }));
  const schedules = calculations.rateSchedules ?? [];
  if (!options.length && project.inputs.costingModule === "remedial") {
    const services = quotationTriggers(project).filter(({ kind }) => kind === "service");
    // A combined costing has no independent options. Only show a breakdown when
    // the lines record an explicit grouping; do not invent allocations.
    if (services.length === 1) options.push({ id: "service", code: "", name: services[0].key, proposalTotal: calculations.proposalTotal });
  }
  return {
    currency: project.inputs.quoteCurrency,
    total: calculations.allOptionsProposalTotal ?? calculations.proposalTotal,
    options,
    shared: options.length ? calculations.commonProposalTotal ?? 0 : 0,
    rates: schedules.filter((item) => item.pricingBasis === "day_rate").map((item) => ({
      name: item.workPackageName, daily: item.productiveProposalRate, mobilisation: item.mobilisationProposal, standDown: item.standbyProposalRate
    }))
  };
}
