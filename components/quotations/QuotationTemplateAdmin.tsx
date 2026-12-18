"use client";

import { useEffect, useState } from "react";
import { Copy, Plus, Save, Search } from "lucide-react";
import { useAuth } from "@/lib/authContext";
import { createBrowserSupabaseClient } from "@/lib/supabaseClient";
import { defaultRepairCatalog } from "@/lib/repairCatalog";
import { normaliseSurveyRates } from "@/lib/costing/survey/defaults";
import { MAX_CONTENT_BYTES, MAX_SECTIONS, newQuotationSection, starterTemplates, type Entry, type LibraryEntry, type Template } from "@/lib/quotations/model";
import type { QuotationTrigger } from "@/lib/quotations/assembly";
import type { AdminRates, RepairCatalog } from "@/lib/types";
import { QuoteField, SectionEditor, SectionList } from "./SectionEditor";
import { starterLibrary } from "@/lib/quotations/starterLibrary";
import { CoverDesigner, FirstPageBackground, PdfAppendices } from "./CoverDesigner";
import { standardCover } from "@/lib/quotations/cover";
import { QuotationPreview } from "./QuotationPreview";
import { QuotationBranding } from "./QuotationBranding";
import type { Draft } from "@/lib/quotations/model";
import { faceLetterhead, faceLetterheadPreview, defaultQuotationBrand, quotationBrandGroup } from "@/lib/quotations/branding";
import { isAutoStoreLetter, oldSurveyPrompts } from "@/lib/quotations/surveyLetter";

const services = ["Repairs", "Grinding", "Screeding", "Design Review", "Site Supervision"];
const surveyTypes = ["AutoStore", "Fmin", "Exotec", "Robotics", "Level Survey Only", "Prof Runs Only", "Bespoke"];
type Mode = "templates" | "covers" | "library" | "branding";
const fields = "id,name,content";
const blankTemplate: Template = { applicability: "all", layout: "proposal", includeLibrary: true, sections: [], prompts: [] };

export function QuotationTemplateAdmin() {
  const auth = useAuth();
  const companyId = auth.activeCompany.id;
  const [mode, setMode] = useState<Mode>("templates");
  const [templates, setTemplates] = useState<Entry<Template>[]>([]);
  const [library, setLibrary] = useState<Entry<LibraryEntry>[]>([]);
  const [template, setTemplate] = useState<Entry<Template> | null>(null);
  const [standard, setStandard] = useState<Entry<LibraryEntry> | null>(null);
  const [sectionId, setSectionId] = useState("");
  const [repairTypes, setRepairTypes] = useState(defaultRepairCatalog.types);
  const [testTypes, setTestTypes] = useState(normaliseSurveyRates().testCatalog);
  const [query, setQuery] = useState("");
  const [destination, setDestination] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [dirty, setDirty] = useState(false);
  const [designOpen, setDesignOpen] = useState(false);
  const [ruleKind, setRuleKind] = useState<QuotationTrigger["kind"]>("service");
  const [ruleKey, setRuleKey] = useState("");

  useEffect(() => {
    const client = createBrowserSupabaseClient();
    if (!client) return;
    let active = true;
    const load = async () => {
      const { data: enabled, error: accessError } = await client.rpc("quotations_enabled", { target_company: companyId });
      if (accessError || !enabled) throw new Error("Quotations are not available for this company.");
      const [{ data: available, error: templateError }, { data: sections, error: libraryError }, { data: catalogue }, { data: rates }] = await Promise.all([
        client.from("quotation_templates").select(fields).eq("company_id", companyId).order("name"),
        client.from("quotation_sections").select(fields).eq("company_id", companyId).order("name"),
        client.from("repair_catalogs").select("repair_types").eq("company_id", companyId).maybeSingle(),
        client.from("admin_rates").select("rates").eq("company_id", companyId).maybeSingle()
      ]);
      if (templateError || libraryError) throw new Error("Could not load quotation templates. Reload to try again.");
      if (!active) return;
      setTemplates((available ?? []) as Entry<Template>[]);
      setLibrary((sections ?? []) as Entry<LibraryEntry>[]);
      if (Array.isArray(catalogue?.repair_types) && catalogue.repair_types.length) setRepairTypes(catalogue.repair_types as RepairCatalog["types"]);
      setTestTypes(normaliseSurveyRates((rates?.rates as AdminRates | undefined)?.surveyRates).testCatalog);
    };
    void load().catch((err: Error) => { if (active) setError(err.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const current = template?.content.sections.find(({ id }) => id === sectionId) ?? template?.content.sections[0];
  const trigger = standard?.content.section.trigger;
  const matches = (entry: Entry<Template | LibraryEntry>) => !("deleted" in entry.content && entry.content.deleted) && (includeArchived || !entry.content.archived) &&
    [entry.name, ...("match" in entry.content ? (entry.content.match ?? []).map(({ key }) => key) : [])].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const leave = () => !dirty || confirm("Discard unsaved template or library changes?");
  const editTemplate = (entry: Entry<Template>, changed = false) => {
    const surveyLetter = entry.content.layout === "letter" && (entry.content.letterStyle === "survey" || isAutoStoreLetter(entry.name));
    const prompts = surveyLetter ? entry.content.prompts.filter(({ label }) => !oldSurveyPrompts.has(label.trim().toLowerCase())) : entry.content.prompts;
    setTemplate({ ...entry, content: { ...entry.content, prompts } });
    setSectionId(entry.content.sections[0]?.id ?? ""); setDesignOpen(Boolean(entry.content.coverPreset)); setDirty(changed); setStatus(""); setError("");
  };
  const patchTemplate = (patch: Partial<Template>) => { if (template) { setTemplate({ ...template, content: { ...template.content, ...patch } }); setDirty(true); } };
  const blankStandard = () => ({ id: "", name: "", content: { section: { ...newQuotationSection(), trigger: { kind: "repair", key: "" } as QuotationTrigger } } });

  async function save(archive?: boolean) {
    const client = createBrowserSupabaseClient();
    const item = mode === "library" ? standard : template;
    if (!client || !item) return;
    setError(""); setStatus("");
    if (!item.name.trim()) { setError("Enter a name."); return; }
    if (mode === "library" && (!trigger?.key || !standard?.content.section.title.trim() || !standard.content.section.body.trim() && !standard.content.section.images.length)) {
      setError("Choose the costing item and add a heading and content."); return;
    }
    const content = { ...item.content, ...(archive === undefined ? {} : { archived: archive }) };
    if ((template?.content.sections.length ?? 0) > MAX_SECTIONS || new Blob([JSON.stringify(content)]).size > MAX_CONTENT_BYTES) { setError("Remove some images or sections before saving."); return; }
    setSaving(true);
    try {
      const table = mode === "library" ? "quotation_sections" : "quotation_templates";
      const row = { company_id: companyId, name: item.name.trim(), content, updated_at: new Date().toISOString() };
      const request = item.id ? client.from(table).update(row).eq("id", item.id).eq("company_id", companyId) : client.from(table).insert(row);
      const { data, error: saveError } = await request.select(fields).single();
      if (saveError || !data) throw new Error(saveError?.message ?? "Could not save.");
      if (mode !== "library") {
        const saved = data as Entry<Template>;
        setTemplate(saved); setTemplates((previous) => [...previous.filter(({ id }) => id !== saved.id), saved]);
      } else {
        const saved = data as Entry<LibraryEntry>;
        setStandard(saved); setLibrary((previous) => [...previous.filter(({ id }) => id !== saved.id), saved]);
      }
      setDirty(false); setStatus(archive === true ? "Archived." : "Saved.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); }
    finally { setSaving(false); }
  }
  async function deleteTemplate() {
    const client = createBrowserSupabaseClient();
    if (!client || !template?.id || !confirm(`Delete "${template.name}"? Saved quotations will keep their own copy.`)) return;
    setSaving(true); setError(""); setStatus("");
    try {
      // Remove the stored design and retain only a tombstone; no quotation depends on this row.
      const { data, error: removeError } = await client.from("quotation_templates").update({
        name: "Deleted template", content: { ...blankTemplate, coverPreset: template.content.coverPreset, archived: true, deleted: true }
      }).eq("company_id", companyId).eq("id", template.id).select("id").single();
      if (removeError || !data) throw new Error(removeError?.message ?? "The template could not be deleted.");
      setTemplates((entries) => entries.filter(({ id }) => id !== template.id)); setTemplate(null); setDirty(false); setStatus("Deleted.");
    } catch (err) { setError(err instanceof Error ? err.message : "The template could not be deleted."); }
    finally { setSaving(false); }
  }
  async function copy() {
    const client = createBrowserSupabaseClient();
    if (!client || !template?.id || !destination || dirty || auth.role !== "super_admin") return;
    setSaving(true); setError(""); setStatus("");
    try {
      const { error: copyError } = await client.rpc("copy_quotation_template", { template_id: template.id, destination });
      if (copyError) throw new Error(copyError.message);
      setStatus("Template copied. The receiving company can edit its copy independently.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not copy the template."); }
    finally { setSaving(false); }
  }
  const item = mode === "library" ? standard : template;
  const presets = templates.flatMap((entry) => entry.content.coverPreset && !entry.content.archived && !entry.content.deleted && entry.content.cover ? [{ id: entry.id, name: entry.name, design: entry.content.cover }] : []);
  const ruleKeys = (ruleKind === "service" ? services : ruleKind === "survey" ? surveyTypes : ruleKind === "repair" ? repairTypes.map(({ code }) => code) : testTypes.map(({ id }) => id));
  const sampleGroup = quotationBrandGroup(template?.content.applicability === "all" ? undefined : template?.content.applicability);
  const sampleBrand = templates.find(({ content }) => content.brandProfile?.group === sampleGroup)?.content.brandProfile ?? defaultQuotationBrand(auth.activeCompany, sampleGroup);
  const sampleLetter = template?.content.layout === "letter" && (template.content.letterStyle === "survey" || isAutoStoreLetter(template.name));
  const standardLetterhead = sampleLetter && template && isAutoStoreLetter(template.name) && sampleBrand.logo === faceLetterhead && !sampleBrand.useCompanyIdentity;
  const sampleDraft: Draft | null = template ? {
    layout: template.content.layout, title: template.name || "Sample proposal", contact: "Project team", clientAddress: "", date: "Sample quotation date",
    brand: sampleBrand.useCompanyIdentity ? { name: auth.activeCompany.name, colour: auth.activeCompany.branding.primaryColour, logo: "" } : sampleBrand,
    source: { id: "", reference: "SAMPLE-001", revision: "B", client: "Example Client Ltd", location: "Example Warehouse, Industrial Estate" },
    templateName: template.name, sections: template.content.sections, originals: [], showRates: false, priceDisplay: "total",
    price: { currency: auth.activeCompany.defaultCurrency, total: 1250, options: [], shared: 0, rates: [] },
    missing: [], fields: template.content.prompts.map((prompt) => ({ ...prompt, value: "" })),
    cover: template.content.layout === "proposal" ? template.content.cover ?? standardCover : undefined,
    firstPageBackground: template.content.firstPageBackground === undefined && standardLetterhead ? { thumbnail: faceLetterheadPreview } : template.content.firstPageBackground,
    surveyLetter: sampleLetter ? { surveyType: isAutoStoreLetter(template.name) ? "AutoStore" : "Level Survey Only", report: true, errorPlan: false, siteDays: 2 } : undefined,
    scopeQuantities: sampleLetter ? [{ label: "Survey area", unit: "m²", quantity: 688 }] : [],
    appendices: template.content.appendices
  } : null;
  const keys = trigger?.kind === "repair" ? repairTypes.map(({ code, name }) => ({ value: code, label: `${code} / ${name}` }))
    : trigger?.kind === "test" ? testTypes.map(({ id, name }) => ({ value: id, label: name }))
      : (trigger?.kind === "survey" ? surveyTypes : services).map((value) => ({ value, label: value }));

  return <div className="grid gap-4">
    <div><h1 className="text-3xl font-bold">Quotation templates</h1><p className="mt-1 text-sm text-slate-600">{auth.activeCompany.name}</p></div>
    <nav aria-label="Quotation administration" className="flex flex-wrap gap-2">{(["templates", "covers", "library", "branding"] as const).map((value) => <button key={value} className={value === mode ? "primary-button" : "secondary-button"} aria-pressed={value === mode} onClick={() => { if (value !== mode && leave()) { setMode(value); setQuery(""); setDirty(false); setTemplate(null); setStandard(null); setStatus(""); setError(""); } }}>{value === "templates" ? "Document templates" : value === "covers" ? "Cover library" : value === "branding" ? "Document branding" : "Work description library"}</button>)}</nav>
    {loading && <p role="status">Loading quotation settings...</p>}
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">{error}</p>}
    {status && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900">{status}</p>}
    {!loading && mode === "branding" && <QuotationBranding templates={templates} onSave={(entry) => setTemplates((list) => [...list.filter(({ id }) => id !== entry.id), entry])} />}
    {!loading && mode !== "branding" && <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.4fr)]">
      <aside className="app-card grid min-w-0 gap-3 p-4">
        <label className="relative block"><span className="sr-only">Search {mode === "templates" ? "templates" : mode === "covers" ? "covers" : "work descriptions"}</span><Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} /><input className="input w-full !pl-10" placeholder={mode === "templates" ? "Search templates" : mode === "covers" ? "Search covers" : "Search descriptions"} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} />Show archived</label>
        <button type="button" className="primary-button justify-self-start" onClick={() => { if (!leave()) return; if (mode !== "library") editTemplate({ id: "", name: "", content: mode === "covers" ? { ...blankTemplate, includeLibrary: false, coverPreset: true, cover: standardCover } : blankTemplate }, true); else { setStandard(blankStandard()); setDirty(true); } }}><Plus size={16} />{mode === "templates" ? "New template" : mode === "covers" ? "New cover" : "New work description"}</button>
        {(mode === "library" ? library : templates.filter(({ content }) => !content.brandProfile && Boolean(content.coverPreset) === (mode === "covers"))).filter(matches).map((entry) => <button key={entry.id} className={`min-h-10 rounded-lg border p-2 text-left text-sm font-bold ${item?.id === entry.id ? "border-[var(--brand-primary)] bg-slate-50" : ""}`} onClick={() => { if (!leave()) return; if (mode !== "library") editTemplate(entry as Entry<Template>); else { setStandard(entry as Entry<LibraryEntry>); setDirty(false); setStatus(""); } }}>{entry.name}{entry.content.archived ? " (archived)" : "unpublished" in entry.content && entry.content.unpublished ? " (unpublished)" : ""}</button>)}
        {mode === "templates" && <div className="grid gap-2 border-t pt-3"><h2 className="font-bold">Starter layouts</h2>{starterTemplates.filter(matches).map((entry) => <button key={entry.id} className="secondary-button justify-start" onClick={() => { if (leave()) editTemplate({ ...entry, id: "" }, true); }}><Copy size={15} />{entry.name}</button>)}</div>}
        {mode === "library" && <details className="border-t pt-3"><summary className="cursor-pointer font-bold">Starter wording</summary><div className="mt-2 grid max-h-80 gap-2 overflow-auto">{starterLibrary.filter(matches).map((entry) => <button key={entry.id} className="secondary-button justify-start" onClick={() => { if (leave()) { setStandard({ ...entry, id: "", content: { section: { ...entry.content.section, id: crypto.randomUUID() } } }); setDirty(true); setStatus(""); } }}><Copy size={15} />{entry.name}</button>)}</div></details>}
      </aside>
      <section className="app-card grid min-w-0 gap-4 p-4 sm:p-5">
        {!item && <p className="text-sm text-slate-600">Select an existing item or create a new one.</p>}
        {mode === "templates" && template && <fieldset disabled={saving} className="grid min-w-0 gap-4">
          <QuoteField label="Template name" value={template.name} onChange={(name) => { setTemplate({ ...template, name }); setDirty(true); }} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!template.content.unpublished} onChange={(event) => patchTemplate({ unpublished: !event.target.checked })} />Available to estimators</label>
          <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-bold">Costing module<select className="input" value={template.content.applicability} onChange={(event) => patchTemplate({ applicability: event.target.value as Template["applicability"] })}><option value="all">All costings</option><option value="survey">Survey</option><option value="remedial">Remedial</option><option value="qa">QA</option></select></label><label className="grid gap-1 text-sm font-bold">Page layout<select className="input" value={template.content.layout} onChange={(event) => patchTemplate({ layout: event.target.value as Template["layout"] })}><option value="letter">Letter</option><option value="proposal">Proposal with cover page</option></select></label></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={template.content.includeLibrary} onChange={(event) => patchTemplate({ includeLibrary: event.target.checked })} />Automatically include matching work descriptions</label>
          <div className="grid gap-2 border-t pt-3"><h2 className="font-bold">Recommend when the costing includes</h2>
            <div className="flex flex-wrap gap-2">{(template.content.match ?? []).map((rule) => <button key={`${rule.kind}:${rule.key}`} title="Remove matching rule" className="secondary-button" onClick={() => patchTemplate({ match: template.content.match?.filter((item) => item !== rule) })}>{rule.key} <span aria-hidden="true">&times;</span></button>)}</div>
            <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-sm font-bold">Match type<select className="input" value={ruleKind} onChange={(event) => { setRuleKind(event.target.value as QuotationTrigger["kind"]); setRuleKey(""); }}><option value="service">Service</option><option value="survey">Survey type</option><option value="repair">Repair type</option><option value="test">Survey test</option></select></label>
              <label className="grid min-w-0 flex-1 gap-1 text-sm font-bold">Costing selection<select className="input min-w-0" value={ruleKey} onChange={(event) => setRuleKey(event.target.value)}><option value="">Select</option>{ruleKeys.map((key) => <option key={key} value={key}>{testTypes.find(({ id }) => id === key)?.name ?? key}</option>)}</select></label>
              <button className="secondary-button" disabled={!ruleKey || template.content.match?.some(({ kind, key }) => kind === ruleKind && key === ruleKey)} onClick={() => patchTemplate({ match: [...template.content.match ?? [], { kind: ruleKind, key: ruleKey }] })}>Add rule</button></div>
          </div>
          {template.content.layout === "proposal" && <div className="grid gap-3 border-t pt-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={template.content.contentsPage ?? true} onChange={(e) => patchTemplate({ contentsPage: e.target.checked })} />Include contents page</label>
            <button type="button" className="secondary-button justify-self-start" aria-expanded={designOpen} onClick={() => setDesignOpen(!designOpen)}>{designOpen ? "Close cover designer" : "Design cover"}</button>
            {designOpen && <CoverDesigner design={template.content.cover ?? standardCover} presets={presets} onChange={(cover) => patchTemplate({ cover })} />}
          </div>}
          {template.content.layout === "letter" && <div className="grid gap-3 border-t pt-3">
            {template.content.applicability === "survey" && !isAutoStoreLetter(template.name) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(template.content.letterStyle)} onChange={(event) => patchTemplate({ letterStyle: event.target.checked ? "survey" : undefined })} />Use the survey letter layout and include saved scope quantities</label>}
            <FirstPageBackground value={template.content.firstPageBackground ?? undefined} presets={presets} onChange={(firstPageBackground) => patchTemplate({ firstPageBackground: firstPageBackground ?? (standardLetterhead ? null : undefined) })} />
            {standardLetterhead && !template.content.firstPageBackground && <p className="text-sm text-slate-600">{template.content.firstPageBackground === null ? "The original FACE PDF is not applied." : "Default background: Face Letterhead.pdf."} <button type="button" className="font-bold underline" onClick={() => patchTemplate({ firstPageBackground: template.content.firstPageBackground === null ? undefined : null })}>{template.content.firstPageBackground === null ? "Use default PDF" : "Remove default PDF"}</button></p>}
          </div>}
          <PdfAppendices items={template.content.appendices ?? []} change={(appendices) => patchTemplate({ appendices })} />
          {sampleDraft && <details className="rounded-lg border p-3"><summary className="cursor-pointer font-bold">Preview with sample project</summary><div className="mt-3"><QuotationPreview draft={sampleDraft} /></div></details>}
          <div className="grid gap-3 border-t pt-4"><h2 className="font-bold">Quotation fields</h2>{template.content.prompts.map((prompt) => <div key={prompt.id} className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]"><QuoteField label="Field label" value={prompt.label} onChange={(label) => patchTemplate({ prompts: template.content.prompts.map((entry) => entry.id === prompt.id ? { ...entry, label } : entry) })} /><label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={prompt.required} onChange={(event) => patchTemplate({ prompts: template.content.prompts.map((entry) => entry.id === prompt.id ? { ...entry, required: event.target.checked } : entry) })} />Required</label><button className="secondary-button" onClick={() => patchTemplate({ prompts: template.content.prompts.filter(({ id }) => id !== prompt.id) })}>Remove</button></div>)}<button className="secondary-button justify-self-start" disabled={template.content.prompts.length >= 30} onClick={() => patchTemplate({ prompts: [...template.content.prompts, { id: crypto.randomUUID(), label: "New field", required: false }] })}>Add field</button></div>
          <div className="grid gap-3 border-t pt-4"><h2 className="font-bold">Template sections and images</h2><div className="grid min-w-0 gap-4 xl:grid-cols-2"><SectionList sections={template.content.sections} selected={current?.id ?? ""} select={setSectionId} change={(sections) => patchTemplate({ sections })} add={() => { if (template.content.sections.length >= MAX_SECTIONS) return; const section = newQuotationSection("New section"); patchTemplate({ sections: [...template.content.sections, section] }); setSectionId(section.id); }} />{current && <SectionEditor key={current.id} section={current} change={(next) => patchTemplate({ sections: template.content.sections.map((entry) => entry.id === current.id ? next : entry) })} />}</div></div>
        </fieldset>}
        {mode === "covers" && template && <fieldset disabled={saving} className="grid min-w-0 gap-4">
          <QuoteField label="Cover name" value={template.name} onChange={(name) => { setTemplate({ ...template, name }); setDirty(true); }} />
          <CoverDesigner design={template.content.cover ?? standardCover} presets={presets.filter(({ id }) => id !== template.id)} onChange={(cover) => patchTemplate({ cover })} />
        </fieldset>}
        {mode === "library" && standard && <fieldset disabled={saving} className="grid min-w-0 gap-4">
          <QuoteField label="Library name" value={standard.name} onChange={(name) => { setStandard({ ...standard, name }); setDirty(true); }} />
          <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-bold">Costing selection type<select className="input" value={trigger?.kind} onChange={(event) => { setStandard({ ...standard, content: { ...standard.content, section: { ...standard.content.section, trigger: { kind: event.target.value as QuotationTrigger["kind"], key: "" } } } }); setDirty(true); }}><option value="repair">Repair type</option><option value="survey">Survey type</option><option value="service">Service</option><option value="test">Survey test</option></select></label><label className="grid gap-1 text-sm font-bold">Add when selected<select className="input" value={trigger?.key ?? ""} onChange={(event) => { if (!trigger) return; setStandard({ ...standard, content: { ...standard.content, section: { ...standard.content.section, trigger: { ...trigger, key: event.target.value } } } }); setDirty(true); }}><option value="">Select costing item</option>{trigger?.key && !keys.some(({ value }) => value === trigger.key) && <option value={trigger.key}>{trigger.key}</option>}{keys.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label></div>
          <SectionEditor key={standard.content.section.id} section={standard.content.section} change={(section) => { setStandard({ ...standard, content: { ...standard.content, section } }); setDirty(true); }} />
        </fieldset>}
        {item && <div className="flex flex-wrap gap-2 border-t pt-4"><button className="primary-button" disabled={!dirty || saving} onClick={() => void save()}><Save size={16} />{saving ? "Saving..." : "Save"}</button>{item.id && <button className="secondary-button" disabled={saving || dirty} onClick={() => { if (item.content.archived || confirm(`Archive ${item.name}? Existing quotations will not change.`)) void save(!item.content.archived); }}>{item.content.archived ? "Restore" : "Archive"}</button>}{template?.id && mode === "templates" && <button className="secondary-button" disabled={saving || dirty} onClick={() => editTemplate({ ...template, name: `${template.name} (copy)`, id: "", content: { ...template.content, archived: false } }, true)}><Copy size={16} />Duplicate</button>}</div>}
        {mode !== "library" && template?.id && <button className="secondary-button justify-self-start text-red-700" disabled={saving || dirty} onClick={() => void deleteTemplate()}>Delete {mode === "covers" ? "cover" : "template"}</button>}
        {auth.role === "super_admin" && mode === "templates" && template?.id && !template.content.archived && <div className="flex flex-wrap items-end gap-2 border-t pt-3"><label className="grid min-w-0 flex-1 gap-1 text-sm font-bold">Copy to company<select className="input" value={destination} onChange={(event) => setDestination(event.target.value)}><option value="">Select company</option>{auth.companies.filter(({ id, status: state }) => id !== companyId && state === "active").map(({ id, name }) => <option value={id} key={id}>{name}</option>)}</select></label><button className="secondary-button" disabled={saving || dirty || !destination} onClick={() => void copy()}>Copy template</button></div>}
      </section>
    </div>}
  </div>;
}
