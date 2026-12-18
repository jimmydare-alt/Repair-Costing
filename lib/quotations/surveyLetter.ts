import type { SurveyInput } from "../costing/survey/types";
import type { ProjectRecord } from "../types";
import type { ScopeQuantity } from "./project";

export type SurveyLetterFacts = {
  surveyType: string; siteDays?: number; visits?: number; travelDays?: number;
  report: boolean; errorPlan: boolean; dayRate?: boolean;
};

const positive = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
export function surveyLetterFacts(project: ProjectRecord): SurveyLetterFacts | undefined {
  const survey: SurveyInput | undefined = project.inputs.survey;
  if (!survey || project.inputs.costingModule !== "survey") return;
  const details = project.calculations.survey;
  const inHouse = survey.surveyorSupply === "In-house";
  return {
    surveyType: survey.surveyType,
    siteDays: positive(details?.totalDaysOnSite ?? project.calculations.siteDays),
    visits: inHouse ? positive(details?.roundTrips) : undefined,
    travelDays: inHouse ? positive(details?.travelDaysPerPerson) : undefined,
    report: survey.surveyReport === true,
    errorPlan: survey.errorPlan === true,
    dayRate: survey.pricingBasis === "day_rate"
  };
}

export function surveyOpening(facts: SurveyLetterFacts, quantities: ScopeQuantity[], location: string) {
  const format = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 });
  const scope = quantities.filter(({ quantity }) => positive(quantity));
  const display = scope.map(({ label, quantity, unit }) =>
    `${format.format(quantity)} ${unit === "m" ? "linear metres" : unit}${scope.length > 1 ? ` (${label})` : ""}`).join(" and ");
  const name = facts.surveyType === "Level Survey Only" ? "level survey" : facts.surveyType === "Prof Runs Only" ? "Profileograph survey" : facts.surveyType ? `${facts.surveyType} survey` : "survey";
  return `Further to your request, please find our quotation for carrying out the ${name}${display ? ` covering approximately ${display}` : " of the agreed floor area"}${location.trim() ? ` at ${location.trim()}` : ""}.`;
}

export const oldSurveyPrompts = new Set(["survey area and boundaries", "reporting and deliverables", "visit, travel and induction allowances"]);
export const isAutoStoreLetter = (name: string) => name.trim().toLowerCase() === "autostore survey proposal";
