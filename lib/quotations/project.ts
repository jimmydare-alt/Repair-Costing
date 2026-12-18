import type { ProjectRecord } from "../types";
import type { QuotationTrigger } from "./assembly";
import { isSurveyQuantityActive } from "../costing/survey/rules";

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
  const options: Array<{ id: string; code: string; name: string; proposalTotal: number; days?: number; basis?: "fixed" | "day_rate" }> =
    (calculations.packageSummaries ?? []).map(({ id, code, name, proposalTotal, days, pricingBasis }) => ({ id, code, name, proposalTotal, days, basis: pricingBasis }));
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

export type ScopeQuantity = { label: string; quantity: number; unit: string; packageId?: string };
export function quotationScopeQuantities(project: ProjectRecord): ScopeQuantity[] {
  const { inputs, calculations } = project;
  const rows: ScopeQuantity[] = [];
  const push = (label: string, quantity: number, unit: string, packageId?: string) => {
    if (Number.isFinite(quantity) && quantity > 0) rows.push({ label, quantity, unit, packageId });
  };
  if (inputs.survey && (inputs.costingModule === "survey" || inputs.qa?.surveyIncluded)) {
    const survey = inputs.survey;
    for (const [key, label, unit] of [
      ["autoStoreArea", "AutoStore survey area", "m²"], ["fminRuns", "Fmin survey length", "m"],
      ["exotecRuns", "Exotec survey length", "m"], ["exotecArea", "Exotec survey area", "m²"],
      ["roboticsArea", "Robotics survey area", "m²"], ["levelSurveyArea", "Level survey area", "m²"],
      ["profRunsOnly", "Profileograph survey length", "m"]
    ] as const) {
      if (survey.surveyType && isSurveyQuantityActive(survey.surveyType, key)) push(label, survey[key], unit);
    }
  }
  for (const repair of calculations.repairPricing ?? []) for (const row of repair.rows) push(row.label, row.quantity, row.unit === "m2" ? "m²" : row.unit, repair.packageId);
  if (inputs.includeScreeding && inputs.screeding?.enabled && inputs.pricingMode !== "selectable") push("Screed area", inputs.screeding.areaM2, "m²");
  if (inputs.pricingMode === "selectable") for (const option of inputs.workPackages ?? []) {
    if (option.service === "Screeding" && option.screeding) push("Screed area", option.screeding.areaM2, "m²", option.id);
  }
  return rows;
}
