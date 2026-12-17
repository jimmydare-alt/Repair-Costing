import { defaultRepairCatalog } from "../repairCatalog";
import type { QuotationSection } from "./assembly";
import type { Entry, LibraryEntry } from "./model";

// Starter wording intentionally avoids technical tolerances and contractual commitments.
const suggestions: Array<[QuotationSection["trigger"], string, string]> = [
  [{ kind: "service", key: "Repairs" }, "Floor repairs", "The proposed repairs address the areas identified in the project scope. Confirm the limits and sequence of work before commencement."],
  [{ kind: "service", key: "Grinding" }, "Corrective grinding", "Carry out corrective grinding to the agreed floor areas. Confirm the target flatness, survey method and any required verification before works begin."],
  [{ kind: "service", key: "Screeding" }, "Screed overlay", "Prepare the agreed floor area and apply the specified screed system. Confirm the system, levels, finish and access requirements for this project."],
  [{ kind: "service", key: "Design Review" }, "Design review", "Review the agreed design information and report the findings within the scope of this proposal."],
  [{ kind: "service", key: "Site Supervision" }, "Site supervision", "Provide site supervision for the activities and visits agreed for this project."],
  ...["AutoStore", "Fmin", "Exotec", "Robotics", "Level Survey Only", "Prof Runs Only", "Bespoke"].map((key): typeof suggestions[number] => [
    { kind: "survey", key }, key === "Level Survey Only" ? "Level survey" : key === "Bespoke" ? "Bespoke survey" : `${key} survey`,
    "Survey the agreed areas and provide the specified reporting. Confirm the applicable specification, survey boundaries and deliverables for this project."
  ]),
  ...defaultRepairCatalog.types.map((type): typeof suggestions[number] => [
    { kind: "repair", key: type.code }, `${type.code} / ${type.name}`,
    type.code === "Type 3" ? "Remove the damaged concrete along the joint edges, reform the edges with the specified repair mortar and reinstate the joint seal." : type.description
  ])
];
export const starterLibrary: Entry<LibraryEntry>[] = suggestions.map(([trigger, title, body], index) => {
  const id = `starter-work-${index}`;
  return { id, name: title, content: { section: { id, title, body, trigger, images: [], placement: "body" } } };
});

export function withStarterWording(library: Entry<LibraryEntry>[]) {
  const sections = library.map(({ content }) => content.section);
  const inherited = starterLibrary.map(({ content }) => content.section)
    .filter((starter) => !sections.some((section) => section.trigger?.kind === starter.trigger?.kind && section.trigger?.key === starter.trigger?.key && section.placement === starter.placement));
  return [...library.filter(({ content }) => !content.archived).map(({ content }) => content.section), ...inherited];
}
