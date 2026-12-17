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

const services = ["Repairs", "Grinding", "Screeding", "Design Review", "Site Supervision"];
const surveyTypes = ["AutoStore", "Fmin", "Exotec", "Robotics", "Level Survey Only", "Prof Runs Only", "Bespoke"];
type Mode = "templates" | "library";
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
  const matches = (entry: Entry<Template | LibraryEntry>) => (includeArchived || !entry.content.archived) && entry.name.toLowerCase().includes(query.trim().toLowerCase());
  const leave = () => !dirty || confirm("Discard unsaved template or library changes?");
  const editTemplate = (entry: Entry<Template>, changed = false) => { setTemplate(entry); setSectionId(entry.content.sections[0]?.id ?? ""); setDirty(changed); setStatus(""); setError(""); };
  const patchTemplate = (patch: Partial<Template>) => { if (template) { setTemplate({ ...template, content: { ...template.content, ...patch } }); setDirty(true); } };
  const blankStandard = () => ({ id: "", name: "", content: { section: { ...newQuotationSection(), trigger: { kind: "repair", key: "" } as QuotationTrigger } } });

  async function save(archive?: boolean) {
    const client = createBrowserSupabaseClient();
    const item = mode === "templates" ? template : standard;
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
      const table = mode === "templates" ? "quotation_templates" : "quotation_sections";
      const row = { company_id: companyId, name: item.name.trim(), content, updated_at: new Date().toISOString() };
      const request = item.id ? client.from(table).update(row).eq("id", item.id).eq("company_id", companyId) : client.from(table).insert(row);
      const { data, error: saveError } = await request.select(fields).single();
      if (saveError || !data) throw new Error(saveError?.message ?? "Could not save.");
      if (mode === "templates") {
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
  const item = mode === "templates" ? template : standard;
  const keys = trigger?.kind === "repair" ? repairTypes.map(({ code, name }) => ({ value: code, label: `${code} / ${name}` }))
    : trigger?.kind === "test" ? testTypes.map(({ id, name }) => ({ value: id, label: name }))
      : (trigger?.kind === "survey" ? surveyTypes : services).map((value) => ({ value, label: value }));

  return <div className="grid gap-4">
    <div><h1 className="text-3xl font-bold">Quotation templates</h1><p className="mt-1 text-sm text-slate-600">{auth.activeCompany.name}</p></div>
    <nav aria-label="Quotation administration" className="flex flex-wrap gap-2">{(["templates", "library"] as const).map((value) => <button key={value} className={value === mode ? "primary-button" : "secondary-button"} aria-pressed={value === mode} onClick={() => { if (value !== mode && leave()) { setMode(value); setQuery(""); setDirty(false); setTemplate(null); setStandard(null); setStatus(""); setError(""); } }}>{value === "templates" ? "Document templates" : "Work description library"}</button>)}</nav>
    {loading && <p role="status">Loading quotation settings...</p>}
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">{error}</p>}
    {status && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900">{status}</p>}
    {!loading && <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.4fr)]">
      <aside className="app-card grid min-w-0 gap-3 p-4">
        <label className="relative block"><span className="sr-only">Search {mode === "templates" ? "templates" : "work descriptions"}</span><Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} /><input className="input w-full !pl-10" placeholder={mode === "templates" ? "Search templates" : "Search descriptions"} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} />Show archived</label>
        <button type="button" className="primary-button justify-self-start" onClick={() => { if (!leave()) return; if (mode === "templates") editTemplate({ id: "", name: "", content: blankTemplate }, true); else { setStandard(blankStandard()); setDirty(true); } }}><Plus size={16} />{mode === "templates" ? "New template" : "New work description"}</button>
        {(mode === "templates" ? templates : library).filter(matches).map((entry) => <button key={entry.id} className={`min-h-10 rounded-lg border p-2 text-left text-sm font-bold ${item?.id === entry.id ? "border-[var(--brand-primary)] bg-slate-50" : ""}`} onClick={() => { if (!leave()) return; if (mode === "templates") editTemplate(entry as Entry<Template>); else { setStandard(entry as Entry<LibraryEntry>); setDirty(false); setStatus(""); } }}>{entry.name}{entry.content.archived ? " (archived)" : ""}</button>)}
        {mode === "templates" && <div className="grid gap-2 border-t pt-3"><h2 className="font-bold">Starter layouts</h2>{starterTemplates.filter(matches).map((entry) => <button key={entry.id} className="secondary-button justify-start" onClick={() => { if (leave()) editTemplate({ ...entry, id: "" }, true); }}><Copy size={15} />{entry.name}</button>)}</div>}
        {mode === "library" && <details className="border-t pt-3"><summary className="cursor-pointer font-bold">Starter wording</summary><div className="mt-2 grid max-h-80 gap-2 overflow-auto">{starterLibrary.filter(matches).map((entry) => <button key={entry.id} className="secondary-button justify-start" onClick={() => { if (leave()) { setStandard({ ...entry, id: "", content: { section: { ...entry.content.section, id: crypto.randomUUID() } } }); setDirty(true); setStatus(""); } }}><Copy size={15} />{entry.name}</button>)}</div></details>}
      </aside>
      <section className="app-card grid min-w-0 gap-4 p-4 sm:p-5">
        {!item && <p className="text-sm text-slate-600">Select an existing item or create a new one.</p>}
        {mode === "templates" && template && <fieldset disabled={saving} className="grid min-w-0 gap-4">
          <QuoteField label="Template name" value={template.name} onChange={(name) => { setTemplate({ ...template, name }); setDirty(true); }} />
          <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-bold">Costing module<select className="input" value={template.content.applicability} onChange={(event) => patchTemplate({ applicability: event.target.value as Template["applicability"] })}><option value="all">All costings</option><option value="survey">Survey</option><option value="remedial">Remedial</option><option value="qa">QA</option></select></label><label className="grid gap-1 text-sm font-bold">Page layout<select className="input" value={template.content.layout} onChange={(event) => patchTemplate({ layout: event.target.value as Template["layout"] })}><option value="letter">Letter</option><option value="proposal">Proposal with cover page</option></select></label></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={template.content.includeLibrary} onChange={(event) => patchTemplate({ includeLibrary: event.target.checked })} />Automatically include matching work descriptions</label>
          <div className="grid gap-3 border-t pt-4"><h2 className="font-bold">Quotation fields</h2>{template.content.prompts.map((prompt) => <div key={prompt.id} className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]"><QuoteField label="Field label" value={prompt.label} onChange={(label) => patchTemplate({ prompts: template.content.prompts.map((entry) => entry.id === prompt.id ? { ...entry, label } : entry) })} /><label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={prompt.required} onChange={(event) => patchTemplate({ prompts: template.content.prompts.map((entry) => entry.id === prompt.id ? { ...entry, required: event.target.checked } : entry) })} />Required</label><button className="secondary-button" onClick={() => patchTemplate({ prompts: template.content.prompts.filter(({ id }) => id !== prompt.id) })}>Remove</button></div>)}<button className="secondary-button justify-self-start" disabled={template.content.prompts.length >= 30} onClick={() => patchTemplate({ prompts: [...template.content.prompts, { id: crypto.randomUUID(), label: "New field", required: false }] })}>Add field</button></div>
          <div className="grid gap-3 border-t pt-4"><h2 className="font-bold">Template sections and images</h2><div className="grid min-w-0 gap-4 xl:grid-cols-2"><SectionList sections={template.content.sections} selected={current?.id ?? ""} select={setSectionId} change={(sections) => patchTemplate({ sections })} add={() => { if (template.content.sections.length >= MAX_SECTIONS) return; const section = newQuotationSection("New section"); patchTemplate({ sections: [...template.content.sections, section] }); setSectionId(section.id); }} />{current && <SectionEditor key={current.id} section={current} change={(next) => patchTemplate({ sections: template.content.sections.map((entry) => entry.id === current.id ? next : entry) })} />}</div></div>
        </fieldset>}
        {mode === "library" && standard && <fieldset disabled={saving} className="grid min-w-0 gap-4">
          <QuoteField label="Library name" value={standard.name} onChange={(name) => { setStandard({ ...standard, name }); setDirty(true); }} />
          <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-bold">Costing selection type<select className="input" value={trigger?.kind} onChange={(event) => { setStandard({ ...standard, content: { ...standard.content, section: { ...standard.content.section, trigger: { kind: event.target.value as QuotationTrigger["kind"], key: "" } } } }); setDirty(true); }}><option value="repair">Repair type</option><option value="survey">Survey type</option><option value="service">Service</option><option value="test">Survey test</option></select></label><label className="grid gap-1 text-sm font-bold">Add when selected<select className="input" value={trigger?.key ?? ""} onChange={(event) => { if (!trigger) return; setStandard({ ...standard, content: { ...standard.content, section: { ...standard.content.section, trigger: { ...trigger, key: event.target.value } } } }); setDirty(true); }}><option value="">Select costing item</option>{trigger?.key && !keys.some(({ value }) => value === trigger.key) && <option value={trigger.key}>{trigger.key}</option>}{keys.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label></div>
          <SectionEditor key={standard.content.section.id} section={standard.content.section} change={(section) => { setStandard({ ...standard, content: { ...standard.content, section } }); setDirty(true); }} />
        </fieldset>}
        {item && <div className="flex flex-wrap gap-2 border-t pt-4"><button className="primary-button" disabled={!dirty || saving} onClick={() => void save()}><Save size={16} />{saving ? "Saving..." : "Save"}</button>{item.id && <button className="secondary-button" disabled={saving || dirty} onClick={() => { if (item.content.archived || confirm(`Archive ${item.name}? Existing quotations will not change.`)) void save(!item.content.archived); }}>{item.content.archived ? "Restore" : "Archive"}</button>}{template?.id && mode === "templates" && <button className="secondary-button" disabled={saving || dirty} onClick={() => editTemplate({ ...template, name: `${template.name} (copy)`, id: "", content: { ...template.content, archived: false } }, true)}><Copy size={16} />Duplicate</button>}</div>}
        {auth.role === "super_admin" && mode === "templates" && template?.id && !template.content.archived && <div className="flex flex-wrap items-end gap-2 border-t pt-3"><label className="grid min-w-0 flex-1 gap-1 text-sm font-bold">Copy to company<select className="input" value={destination} onChange={(event) => setDestination(event.target.value)}><option value="">Select company</option>{auth.companies.filter(({ id, status: state }) => id !== companyId && state === "active").map(({ id, name }) => <option value={id} key={id}>{name}</option>)}</select></label><button className="secondary-button" disabled={saving || dirty || !destination} onClick={() => void copy()}>Copy template</button></div>}
      </section>
    </div>}
  </div>;
}
