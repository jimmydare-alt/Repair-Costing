"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Download, Eye, FileText, RotateCcw, Save } from "lucide-react";
import { useAuth } from "@/lib/authContext";
import { hasPermission, type Company } from "@/lib/company";
import { createBrowserSupabaseClient } from "@/lib/supabaseClient";
import { formatDateTime } from "@/lib/format";
import { normaliseProjectStatus } from "@/lib/workflow";
import { MAX_CONTENT_BYTES, MAX_SECTIONS, matchingTemplates, mergeQuotationCosting, newQuotationSection, quotationCoverValues, quotationDraft, quoteMoney, recommendedTemplate, starterTemplates, validateQuotation, type Draft, type Entry, type LibraryEntry, type PriceDisplay, type SavedQuotation, type Template } from "@/lib/quotations/model";
import type { ProjectRecord } from "@/lib/types";
import { QuoteField, SectionEditor, SectionList } from "./SectionEditor";
import { quotationImage } from "./images";
import { QuotationPreview } from "./QuotationPreview";
import { withStarterWording } from "@/lib/quotations/starterLibrary";
import { CoverDesigner, FirstPageBackground, PdfAppendices } from "./CoverDesigner";
import { standardCover } from "@/lib/quotations/cover";
import { defaultQuotationBrand, faceFooter, faceLetterhead, faceLetterheadPdf, faceLetterheadPreview, quotationBrandGroup, type QuotationBrand } from "@/lib/quotations/branding";
import { isAutoStoreLetter } from "@/lib/quotations/surveyLetter";

const steps = ["Preview", "Details", "Sections", "Pricing", "Cover", "Appendices"] as const;
const rowFields = "id,content,issued_at,updated_at";
const dialogText = "Record this as issued? The saved quotation will be locked. You can create a new draft for subsequent changes.";

async function brandLogo(company: Company) {
  const client = createBrowserSupabaseClient();
  if (client && company.branding.brandingStatus === "approved" && company.branding.logoPath && !company.branding.logoPath.startsWith("/")) {
    const { data } = await client.storage.from("company-branding").download(company.branding.logoPath);
    if (data) return quotationImage(data);
  }
  const fallback = company.name.toLowerCase().includes("face") ? "/face-logo.png" : "/cogri-group-logo.png";
  const response = await fetch(fallback);
  if (!response.ok) throw new Error("The company logo could not be loaded.");
  return quotationImage(await response.blob());
}

async function bundledFile(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("The standard FACE letterhead could not be loaded.");
  return response.blob();
}

async function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The FACE letterhead could not be read."));
    reader.readAsDataURL(blob);
  });
}

export function QuotationDraft({ project }: { project: ProjectRecord }) {
  const auth = useAuth();
  if (!auth.session || !auth.enabledModules.includes("quotation_builder") || project.companyId !== auth.activeCompany.id) return null;
  return <QuotationWorkspace key={`${auth.activeCompany.id}:${project.id}`} project={project} />;
}

function QuotationWorkspace({ project }: { project: ProjectRecord }) {
  const auth = useAuth();
  const companyId = auth.activeCompany.id;
  const canEdit = hasPermission(auth.role, "projects.update");
  const eligible = normaliseProjectStatus(project.status) !== "Draft" || Boolean(project.revisions?.length);
  const [rows, setRows] = useState<SavedQuotation[]>([]);
  const [templates, setTemplates] = useState<Entry<Template>[]>([]);
  const [library, setLibrary] = useState<Entry<LibraryEntry>[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [templateSearch, setTemplateSearch] = useState("");
  const [record, setRecord] = useState<SavedQuotation | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [sectionId, setSectionId] = useState("");
  const [step, setStep] = useState<typeof steps[number]>("Preview");
  const [pdfProof, setPdfProof] = useState("");
  const [task, setTask] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = Boolean(draft && draft !== record?.content);

  useEffect(() => {
    const client = createBrowserSupabaseClient();
    if (!client) return;
    let active = true;
    const load = async () => {
      const { data: enabled, error: accessError } = await client.rpc("quotations_enabled", { target_company: companyId });
      if (accessError || !enabled) throw new Error("Quotations are not available for this company.");
      const { data: saved, error: savedError } = await client.from("project_quotations").select(rowFields).eq("company_id", companyId).eq("project_id", project.id).order("updated_at", { ascending: false });
      const { data: available, error: templateError } = await client.from("quotation_templates").select("id,name,content").eq("company_id", companyId).order("name");
      const { data: standard, error: libraryError } = await client.from("quotation_sections").select("id,name,content").eq("company_id", companyId).order("name");
      if (savedError || templateError || libraryError) throw new Error("The quotation workspace could not be loaded. Reload to try again.");
      if (!active) return;
      const list = (saved ?? []) as SavedQuotation[];
      setRows(list);
      setTemplates((available ?? []) as Entry<Template>[]);
      setLibrary((standard ?? []) as Entry<LibraryEntry>[]);
      if (list.length) {
        setRecord(list[0]);
        setDraft(list[0].content);
        setSectionId(list[0].content.sections[0]?.id ?? "");
        setStep("Preview");
      }
    };
    void load().catch((err: Error) => { if (active) setError(err.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId, project.id]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => () => { if (pdfProof) URL.revokeObjectURL(pdfProof); }, [pdfProof]);

  const revision = project.revisions?.at(-1);
  const source = revision ? { ...project, inputs: revision.inputs, calculations: revision.calculations } : project;
  const allTemplates = [...templates, ...starterTemplates];
  const recommended = recommendedTemplate(allTemplates, source);
  const availableTemplates = matchingTemplates(allTemplates, source).filter(({ name, content }) =>
    [name, ...(content.match ?? []).map(({ key }) => key)].join(" ").toLowerCase().includes(templateSearch.trim().toLowerCase()));
  const selectedTemplate = availableTemplates.find(({ id }) => id === templateId) ?? availableTemplates.find(({ id }) => id === recommended?.id) ?? availableTemplates[0];
  const presets = templates.flatMap(({ id, name, content }) => content.coverPreset && !content.archived && !content.deleted && content.cover ? [{ id, name, design: content.cover }] : []);
  const newer = Boolean(draft && revision?.id && (draft.source.revisionId ? draft.source.revisionId !== revision.id : draft.source.revision !== source.inputs.revision));
  const updatedSnapshot = newer && draft ? quotationDraft(source, auth.activeCompany, draft.brand.logo,
    allTemplates.find(({ name, content }) => name === draft.templateName && !content.deleted && !content.brandProfile) ?? recommended ?? starterTemplates[0],
    withStarterWording(library), draft.brand) : null;
  const delta = draft && updatedSnapshot ? [
    ...(draft.price.total !== updatedSnapshot.price.total || draft.price.currency !== updatedSnapshot.price.currency
      ? [`Selling total: ${quoteMoney(draft.price.total, draft.price.currency)} to ${quoteMoney(updatedSnapshot.price.total, updatedSnapshot.price.currency)}.`] : []),
    ...((draft.selectedWork ?? []).length ? [
      ...updatedSnapshot.selectedWork!.filter((item) => !draft.selectedWork!.some((old) => old.kind === item.kind && old.key === item.key)).map(({ key }) => `Added: ${key}.`),
      ...draft.selectedWork!.filter((item) => !updatedSnapshot.selectedWork!.some((next) => next.kind === item.kind && next.key === item.key)).map(({ key }) => `Removed: ${key}.`)
    ] : []),
    ...(JSON.stringify(draft.scopeQuantities ?? []) !== JSON.stringify(updatedSnapshot.scopeQuantities ?? []) ? ["Scope quantities changed."] : [])
  ] : [];
  const current = draft?.sections.find(({ id }) => id === sectionId) ?? draft?.sections[0];
  const busy = Boolean(task);

  function change(patch: Partial<Draft>) {
    setDraft((previous) => previous ? { ...previous, ...patch } : null);
    setStatus(""); setPdfProof("");
  }
  function show(saved: SavedQuotation | null) {
    if (dirty && !window.confirm("Discard unsaved quotation changes?")) return;
    setRecord(saved); setDraft(saved?.content ?? null); setSectionId(saved?.content.sections[0]?.id ?? "");
    setError(""); setStatus(""); setPdfProof(""); setStep("Preview");
  }
  async function run(label: string, operation: () => Promise<void>) {
    setTask(label); setError(""); setStatus("");
    try { await operation(); }
    catch (err) { setError(err instanceof Error ? err.message : "The quotation could not be updated."); }
    finally { setTask(""); }
  }
  async function create() {
    if (!selectedTemplate || !eligible) return;
    await run("Preparing...", async () => {
      const company = auth.activeCompany;
      const group = quotationBrandGroup(source.inputs.costingModule);
      const profile = templates.find(({ content }) => content.brandProfile?.group === group)?.content.brandProfile ?? defaultQuotationBrand(company, group);
      const packaged = !profile.useCompanyIdentity && profile.logo === faceLetterhead;
      const identity: QuotationBrand = {
        name: profile.useCompanyIdentity ? company.name : profile.name,
        colour: profile.useCompanyIdentity ? company.branding.primaryColour : profile.colour,
        logo: profile.useCompanyIdentity ? await brandLogo(company) : packaged ? await quotationImage(await bundledFile(faceLetterhead)) : profile.logo,
        footerImage: !profile.useCompanyIdentity && profile.footerImage === faceFooter ? await quotationImage(await bundledFile(faceFooter)) : profile.useCompanyIdentity ? undefined : profile.footerImage,
        footer: profile.footer, signOff: profile.signOff, terms: profile.terms
      };
      const next = quotationDraft(source, company, "", selectedTemplate, withStarterWording(library), identity);
      if (next.surveyLetter && isAutoStoreLetter(next.templateName) && packaged && next.firstPageBackground === undefined) {
        next.firstPageBackground = { background: await dataUrl(await bundledFile(faceLetterheadPdf)), thumbnail: await quotationImage(await bundledFile(faceLetterheadPreview)) };
      }
      setDraft(next); setRecord(null); setSectionId(next.sections[0]?.id ?? ""); setPdfProof(""); setStep("Preview");
    });
  }
  async function persist() {
    const client = createBrowserSupabaseClient();
    if (!client || !draft || record?.issued_at) return null;
    if (draft.sections.length > MAX_SECTIONS || new Blob([JSON.stringify(draft)]).size > MAX_CONTENT_BYTES) throw new Error("The quotation is too large. Remove some images or sections.");
    const row = { company_id: companyId, project_id: project.id, content: draft };
    const existing = record?.id;
    if (!existing) {
      const { data, error: saveError } = await client.from("project_quotations").insert(row).select(rowFields).single();
      if (saveError || !data) throw new Error(saveError?.message ?? "Could not save this quotation.");
      const saved = data as SavedQuotation;
      setRecord(saved); setDraft(saved.content); setRows((previous) => [saved, ...previous]);
      return saved;
    }
    const query = client.from("project_quotations").update({ content: draft }).eq("company_id", companyId).eq("project_id", project.id).eq("id", existing).is("issued_at", null);
    if (record) query.eq("updated_at", record.updated_at);
    const { data, error: saveError } = await query.select(rowFields).maybeSingle();
    if (saveError || !data) throw new Error(saveError?.message ?? "This draft changed in another tab. Reopen it before saving again.");
    const saved = data as SavedQuotation;
    setRecord(saved); setDraft(saved.content); setRows((previous) => [saved, ...previous.filter(({ id }) => id !== saved.id)]);
    return saved;
  }
  async function issue() {
    if (!draft || !auth.session) return;
    const saved = !record || dirty ? await persist() : record;
    if (!saved) throw new Error("Save the quotation before issuing.");
    const query = new URLSearchParams({ id: saved.id, company: companyId, updated: saved.updated_at });
    const response = await fetch(`/api/quotations/export?${query}`, { method: "POST", headers: { Authorization: `Bearer ${auth.session.access_token}` } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Could not issue quotation.");
    const updated = { ...saved, issued_at: result.issued_at, updated_at: result.updated_at } as SavedQuotation;
    setRecord(updated); setDraft(updated.content); setRows((previous) => [updated, ...previous.filter(({ id }) => id !== updated.id)]);
    setPdfProof(""); setStatus("Issued quotation saved and locked.");
  }
  function updateCosting() {
    if (!draft || !updatedSnapshot || record?.issued_at || !confirm("Use the latest costing and keep your wording and images? This creates a new draft and leaves the previous quotation as it was.")) return;
    setDraft(mergeQuotationCosting(draft, updatedSnapshot)); setRecord(null); setSectionId(""); setPdfProof(""); setStep("Preview");
    setStatus("Updated costing brought into a new draft. Check the scope and pricing before issue.");
  }
  async function exportBlob(format: "pdf" | "docx") {
    const saved = !record || dirty ? await persist() : record;
    if (!saved) throw new Error("Save the quotation before exporting.");
    const query = new URLSearchParams({ id: saved.id, company: companyId, format });
    const response = await fetch(`/api/quotations/export?${query}`, { headers: { Authorization: `Bearer ${auth.session!.access_token}` } });
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "The download failed.");
    return response.blob();
  }
  async function previewPdf() {
    if (!draft || !auth.session) return;
    await run("Preparing PDF proof...", async () => { setPdfProof(URL.createObjectURL(await exportBlob("pdf"))); setStep("Preview"); });
  }
  async function download(format: "pdf" | "docx") {
    if (!draft || !auth.session) return;
    await run(format === "pdf" ? "Generating PDF..." : "Generating Word...", async () => {
      const cached = format === "pdf" && pdfProof && !dirty;
      const href = cached ? pdfProof : URL.createObjectURL(await exportBlob(format));
      const link = document.createElement("a");
      link.href = href; link.download = `${draft.source.reference.replace(/[^a-z0-9_-]/gi, "-")}-quotation${record?.issued_at ? "" : "-draft"}.${format}`;
      document.body.append(link); link.click(); link.remove();
      if (!cached) window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
      setStatus(format === "pdf" ? "PDF downloaded." : "Word document downloaded. External edits are not saved here.");
    });
  }
  function addSection() {
    if (!draft || draft.sections.length >= MAX_SECTIONS) return;
    const section = newQuotationSection("New section");
    change({ sections: [...draft.sections, section] }); setSectionId(section.id);
  }

  return <section className="app-card-strong" aria-label="Project quotations">
    <div className="panel-heading flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-xl font-bold">Quotations</h2><p className="text-sm text-slate-600">Client documents from a saved costing.</p></div>
      {hasPermission(auth.role, "company.manage") && <Link className="secondary-button" href="/quotation-templates" onClick={(event) => { if (dirty && !confirm("Discard unsaved quotation changes?")) event.preventDefault(); }}>Manage templates</Link>}
    </div>
    <div className="grid gap-4 p-4 sm:p-5">
      {loading && <p role="status">Loading quotations...</p>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">{error}</p>}
      {status && <p role="status" className="text-sm font-bold text-emerald-800">{status}</p>}
      {!loading && rows.length > 0 && <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-0 basis-full gap-1 text-sm font-bold sm:flex-1">Saved quotations<select className="input w-full min-w-0" value={record?.id ?? ""} disabled={busy} onChange={(event) => { const selected = rows.find(({ id }) => id === event.target.value); if (selected) show(selected); }}><option value="" disabled>Choose saved quotation</option>{rows.map((entry) => <option value={entry.id} key={entry.id}>{entry.issued_at ? "Issued" : "Draft"} | {entry.content.title} | Costing {entry.content.source.revision} | {formatDateTime(entry.updated_at)}</option>)}</select></label>
        {eligible && canEdit && <button className="secondary-button" disabled={busy} onClick={() => show(null)}>New quotation</button>}
        {record?.issued_at && draft && canEdit && <button className="secondary-button" disabled={busy} onClick={() => { change({ issuedPdf: undefined }); setRecord(null); setStep("Preview"); setStatus("New draft copied from the issued quotation."); }}>Copy to new draft</button>}
      </div>}
      {!loading && !draft && canEdit && eligible && <div className="flex flex-wrap items-end gap-3">
        <div className="basis-full sm:basis-72"><QuoteField label="Search quotation templates" value={templateSearch} onChange={(value) => { setTemplateSearch(value); setTemplateId(""); }} /></div>
        <label className="grid min-w-0 flex-1 gap-1 text-sm font-bold">Quotation template<select className="input w-full" value={selectedTemplate?.id ?? ""} disabled={busy} onChange={(event) => setTemplateId(event.target.value)}>{availableTemplates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
        <button className="primary-button" disabled={busy || !selectedTemplate} onClick={() => void create()}><FileText size={17} />{task || "Create quotation"}</button>
        <p className="basis-full text-sm text-slate-600">{selectedTemplate?.id === recommended?.id && selectedTemplate ? "Recommended from the saved costing." : !selectedTemplate ? "No templates match your search." : "Template selected manually."}</p>
      </div>}
      {!loading && !draft && !eligible && <p className="text-sm text-slate-600">Complete the costing before creating a quotation.</p>}
      {!loading && !draft && eligible && !canEdit && <p className="text-sm text-slate-600">No saved quotations yet.</p>}
      {draft && <div className="grid min-w-0 gap-4">
        {newer && canEdit && !record?.issued_at && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-950"><div><b>Costing revision {source.inputs.revision} is available.</b>{delta.length > 0 && <p className="mt-1">{delta.join(" ")}</p>}</div><button className="secondary-button" disabled={busy} onClick={updateCosting}>Use latest costing</button></div>}
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-slate-600">Costing revision <b>{draft.source.revision}</b> {record?.issued_at ? ` | Issued ${formatDateTime(record.issued_at)}` : dirty ? " | Unsaved changes" : " | Saved draft"}</p>{canEdit && !record?.issued_at && <button className="secondary-button" disabled={busy || !dirty} onClick={() => void run("Saving...", async () => { await persist(); setStatus("Quotation draft saved."); })}><Save size={16} />{task || "Save draft"}</button>}</div>
        <p className="text-sm text-slate-600">Issuing as <b>{draft.brand.name}</b></p>
        {canEdit && !record?.issued_at && <nav aria-label="Quotation steps" className="flex flex-wrap gap-2 border-b pb-3">{steps.map((item) => <button key={item} type="button" className={`min-h-10 rounded-full border px-4 py-2 text-sm font-bold motion-safe:transition-colors ${item === step ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white" : "bg-white hover:bg-slate-50"}`} aria-current={item === step ? "step" : undefined} onClick={() => { setStep(item); setError(""); }}>{item === "Cover" && draft.layout === "letter" ? "Background" : item}</button>)}</nav>}
        {record?.issued_at || !canEdit ? (pdfProof ? <iframe className="h-[68vh] w-full rounded-lg border" title="Quotation PDF proof" src={pdfProof} /> : <QuotationPreview draft={draft} />) : <fieldset disabled={busy} className="min-w-0">
          {step === "Details" && <div className="grid gap-4 md:grid-cols-2"><QuoteField label="Quotation title" value={draft.title} onChange={(title) => change({ title })} required /><QuoteField label="Quotation date" value={draft.date} onChange={(date) => change({ date })} type="date" /><QuoteField label="Client contact" value={draft.contact} onChange={(contact) => change({ contact })} /><QuoteField label="Client address" value={draft.clientAddress} onChange={(clientAddress) => change({ clientAddress })} multiline />
            {draft.fields.map((field) => <QuoteField key={field.id} label={field.label} value={field.value} multiline required={field.required} onChange={(value) => change({ fields: draft.fields.map((item) => item.id === field.id ? { ...item, value } : item) })} />)}</div>}
          {step === "Sections" && <div className="grid gap-4">
            {Boolean(draft.scopeQuantities?.length) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.showScopeQuantities ?? false} onChange={(event) => change({ showScopeQuantities: event.target.checked })} />Include quantities from the saved costing</label>}
            {draft.missing.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><b>No standard wording configured for:</b> {draft.missing.map(({ key }) => key).join(", ")}.</div>}
            <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
              <div className="grid content-start gap-3"><h3 className="font-bold">Included sections</h3><SectionList sections={draft.sections} selected={current?.id ?? ""} select={setSectionId} change={(sections) => change({ sections })} originals={draft.originals} restore={(section) => { change({ sections: [...draft.sections, section] }); setSectionId(section.id); }} add={addSection} /></div>
              {current && <div className="grid min-w-0 content-start gap-3 border-slate-200 lg:border-l lg:pl-5"><div><h3 className="font-bold">Edit section</h3><p className="text-sm text-slate-600">These edits apply to this quotation only.</p></div><SectionEditor key={current.id} section={current} options={draft.price.options} change={(next) => change({ sections: draft.sections.map((item) => item.id === current.id ? next : item) })} />{draft.originals.some(({ id }) => id === current.id) && <button className="secondary-button justify-self-start" onClick={() => change({ sections: draft.sections.map((item) => item.id === current.id ? draft.originals.find(({ id }) => id === current.id)! : item) })}><RotateCcw size={15} />Restore original</button>}</div>}
            </div>
          </div>}
          {step === "Pricing" && <div className="grid gap-3"><label className="grid max-w-lg gap-1 text-sm font-bold">Client pricing display<select className="input" value={draft.priceDisplay} onChange={(event) => change({ priceDisplay: event.target.value as PriceDisplay })}><option value="total">Single total</option><option value="breakdown" disabled={!draft.price.options.length}>Separate option prices</option><option value="both" disabled={!draft.price.options.length}>Both</option></select></label>{!draft.price.options.length && <p className="text-sm text-slate-600">This costing has no separately priced options. The saved project total is used.</p>}{draft.price.rates.length > 0 && <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={draft.showRates} onChange={(event) => change({ showRates: event.target.checked })} />Include day-rate, mobilisation and stand-down schedule</label>}<div className="grid gap-1 rounded-lg border p-3">{(draft.priceDisplay !== "total" ? draft.price.options : []).map((option) => <div key={option.id} className="flex flex-wrap justify-between gap-2 border-b py-2 text-sm"><span>{[option.code, option.name].filter(Boolean).join(". ")}{option.days ? ` (${option.days} site days)` : ""}</span><b>{quoteMoney(option.proposalTotal, draft.price.currency)}</b></div>)}{draft.priceDisplay !== "total" && draft.price.shared !== 0 && <div className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>Shared costs, charged once</span><b>{quoteMoney(draft.price.shared, draft.price.currency)}</b></div>}{(draft.priceDisplay !== "breakdown" || !draft.price.options.length) && <div className="flex flex-wrap justify-between gap-2 py-2 font-bold"><span>Saved proposal total</span><span>{quoteMoney(draft.price.total, draft.price.currency)}</span></div>}</div><p className="text-sm text-slate-600">Prices are taken from the saved costing. Budget and markup are not included.</p></div>}
          {step === "Pricing" && draft.price.options.length > 1 && <div className="mt-4 grid gap-3 border-t pt-4">
            <label className="grid max-w-md gap-1 text-sm font-bold">Present breakdown as<select className="input" value={draft.packagePresentation ?? "options"} onChange={(event) => change({ packagePresentation: event.target.value as "options" | "phases" })}><option value="options">Separately priced options</option><option value="phases">Phases in one proposal</option></select></label>
            <div className="grid gap-3 md:grid-cols-2">{draft.price.options.map((option, index) => <QuoteField key={option.id} label={`Client label for ${option.name}`} value={draft.packageLabels?.[option.id] ?? (draft.packagePresentation === "phases" ? `Phase ${index + 1}: ${option.name}` : [option.code, option.name].filter(Boolean).join(". "))} onChange={(value) => change({ packageLabels: { ...draft.packageLabels, [option.id]: value } })} />)}</div>
          </div>}
          {step === "Cover" && (draft.layout === "proposal" ? <CoverDesigner design={draft.cover ?? standardCover} presets={presets} values={quotationCoverValues(draft)} onChange={(cover) => change({ cover })} /> : <FirstPageBackground value={draft.firstPageBackground ?? undefined} presets={presets} onChange={(firstPageBackground) => change({ firstPageBackground: firstPageBackground ?? null })} />)}
          {step === "Appendices" && <PdfAppendices items={draft.appendices ?? []} change={(appendices) => change({ appendices })} />}
          {step === "Preview" && <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(160px,1fr)_minmax(0,4fr)]">
            <aside className="grid gap-2 rounded-lg border p-3 text-sm"><h3 className="font-bold">Document outline</h3>
              {(draft.layout === "proposal" ? ["Cover", "Details", "Sections", "Pricing", "Appendices"] as const : ["Details", "Sections", "Pricing", "Appendices"] as const).map((part) => <button key={part} className="min-h-10 rounded-md border px-2 text-left font-semibold hover:bg-slate-50" onClick={() => setStep(part)}>{part}</button>)}
              {(draft.missing.length > 0 || validateQuotation(draft)) && <p className="rounded-md bg-amber-50 p-2 text-amber-950"><b>Needs attention</b><br />{[validateQuotation(draft), draft.missing.length > 0 ? `Check standard wording for ${draft.missing.map(({ key }) => key).join(", ")}.` : ""].filter(Boolean).join(" ")}</p>}
            </aside>
            {pdfProof ? <iframe className="h-[68vh] w-full rounded-lg border bg-slate-100" title="Quotation PDF proof" src={pdfProof} /> : <QuotationPreview draft={draft} />}
          </div>}
          {step !== "Preview" && <div className="mt-4 flex justify-end"><button className="primary-button" onClick={() => setStep("Preview")}>Back to preview</button></div>}
        </fieldset>}
        {(step === "Preview" || Boolean(record?.issued_at) || !canEdit) && <div className="flex flex-wrap gap-2">
          <button className="secondary-button" disabled={busy || (!canEdit && !record)} onClick={() => void previewPdf()}><Eye size={16} />{task === "Preparing PDF proof..." ? task : "Preview PDF"}</button>
          <button className="primary-button" disabled={busy || (!canEdit && !record)} onClick={() => void download("pdf")}><Download size={16} />{task === "Generating PDF..." ? task : "Download PDF"}</button>
          <button className="secondary-button" disabled={busy || (!canEdit && !record)} onClick={() => void download("docx")}><Download size={16} />{task === "Generating Word..." ? task : "Download Word"}</button>
          {(draft.cover?.background || draft.firstPageBackground?.background || Boolean(draft.appendices?.length)) && <p className="basis-full text-sm text-slate-600">PDF preserves the uploaded artwork and appendices. Word uses editable formatting and lists any PDF appendices separately.</p>}
          {canEdit && !record?.issued_at && <button className="secondary-button" disabled={busy} onClick={() => { const problem = validateQuotation(draft); if (problem) setError(problem); else dialog.current?.showModal(); }}>Record as issued</button>}
        </div>}
      </div>}
    </div>
    <dialog ref={dialog} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }} className="pricing-dialog" aria-labelledby="quotation-issue-title">
      <h3 id="quotation-issue-title" className="text-xl font-bold">Record quotation as issued</h3><p className="my-4 text-sm text-slate-700">{dialogText}</p>
      <div className="flex flex-wrap justify-end gap-2"><button className="secondary-button" onClick={() => dialog.current?.close()}>Cancel</button><button className="primary-button" onClick={() => { dialog.current?.close(); void run("Recording issue...", issue); }}>Confirm issue</button></div>
    </dialog>
  </section>;
}
