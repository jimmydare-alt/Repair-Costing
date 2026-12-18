export type QuotationTrigger = { kind: "repair" | "survey" | "service" | "test"; key: string };

export type QuotationSection = {
  id: string;
  title: string;
  body: string;
  images: string[];
  trigger?: QuotationTrigger;
  placement: "body" | "appendix" | "cover";
  packageId?: string;
  layout?: "stacked" | "side-by-side" | "image-first";
};

export type QuotationAssembly = {
  sections: QuotationSection[];
  missing: QuotationTrigger[];
};

const triggerId = (trigger: QuotationTrigger) => `${trigger.kind}:${trigger.key}`;

/** Build a detached quotation snapshot without repeating content for repeated work lines. */
export function assembleQuotationSections(template: QuotationSection[], library: QuotationSection[], selected: QuotationTrigger[]): QuotationAssembly {
  const distinct = new Map(selected.map((item) => [triggerId(item), item]));
  const matches = library.filter((section) => section.trigger && distinct.has(triggerId(section.trigger)));
  const found = new Set(matches.flatMap((section) => section.trigger ? [triggerId(section.trigger)] : []));
  return {
    sections: [...template, ...matches].map((section) => ({ ...section, trigger: section.trigger ? { ...section.trigger } : undefined, images: [...section.images] })),
    missing: [...distinct.values()].filter((trigger) => !found.has(triggerId(trigger))).map((trigger) => ({ ...trigger }))
  };
}
