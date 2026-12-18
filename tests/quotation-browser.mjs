import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const group = "10000000-0000-0000-0000-000000000001";
const other = "10000000-0000-0000-0000-000000000002";
const userId = "20000000-0000-0000-0000-000000000001";
const actor = { id: userId, email: "tester@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01" };
const expires = Math.floor(Date.now() / 1000) + 3600;
const token = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${Buffer.from(JSON.stringify({ sub: userId, exp: expires, role: "authenticated" })).toString("base64url")}.test`;
const session = { access_token: token, refresh_token: "fixture-refresh", expires_at: expires, expires_in: 3600, token_type: "bearer", user: actor };
const companies = [{ id: group, name: "CoGri Group", status: "active", default_currency: "GBP" }, { id: other, name: "Disabled Company", status: "active" }];
const inputs = { costingModule: "remedial", projectReference: "TEST-Q1", client: "Fixture Client", location: "Fixture Site", revision: "B", quoteCurrency: "GBP", includeRepairs: true, repairs: { enabled: true, repairLines: [{ repairTypeCode: "Type 3", lengthM: 10 }] }, pricingMode: "combined" };
const calculations = { proposalTotal: 1250, budgetCost: 1000, budgetProfit: 250, budgetMarkup: 25, siteDays: 2, serviceSummary: "Repairs", phaseRows: [], proposalLines: [], budgetLines: [], repairMaterialCalcs: [], travelTotal: 0 };
const project = { id: "fixture-project", company_id: group, status: "Costing Complete", inputs, calculations, created_at: "2026-01-01", revisions: [{ id: "rv-b", inputs, calculations }], accounts_status: "Not Required" };
const surveyInputs = { ...inputs, costingModule: "survey", projectReference: "TEST-LEGACY-SURVEY", includeRepairs: false, survey: { surveyType: "AutoStore" } };
const surveyCalculations = { ...calculations, serviceSummary: "AutoStore Survey", proposalTotal: 1495.5 };
const surveyProject = { ...project, id: "fixture-legacy-survey", inputs: surveyInputs, calculations: surveyCalculations, revisions: [{ id: "rv-legacy", inputs: surveyInputs, calculations: surveyCalculations }] };
const quotationRows = [];
const templates = [];
const library = [];
const tables = { project_quotations: quotationRows, quotation_templates: templates, quotation_sections: library };
const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS");
  res.setHeader("Content-Type", "application/json");
  const respond = (data, status = 200) => { res.writeHead(status); res.end(JSON.stringify(data)); };
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, "http://localhost");
  const eq = (key) => url.searchParams.get(key)?.replace(/^eq\./, "");
  const single = req.headers.accept?.includes("vnd.pgrst.object");
  if (url.pathname === "/auth/v1/user") return respond(actor);
  if (url.pathname === "/rest/v1/rpc/quotations_enabled") return respond(true);
  const table = url.pathname.split("/").at(-1);
  switch (table) {
    case "profiles": return respond({ id: userId, status: "active", is_super_admin: true, default_company_id: group });
    case "companies": return respond(companies);
    case "company_modules": return respond(["dashboard", "projects", "admin_rates", "remedial_costing", "survey_costing", ...(eq("company_id") === group ? ["quotation_builder"] : [])].map((module_key) => ({ enabled: true, app_modules: { module_key } })));
    case "projects": return respond(eq("company_id") === group ? [project, surveyProject] : []);
    case "admin_rates": case "repair_catalogs": return respond(null);
    case "pl_actuals": case "rate_versions": return respond([]);
  }
  if (Object.hasOwn(tables, table)) {
    const records = tables[table];
    if (eq("company_id") && eq("company_id") !== group) return respond([], 403);
    if (req.method === "POST" || req.method === "PATCH") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const existing = records.find(({ id }) => id === eq("id"));
      if (req.method === "PATCH" && (!existing || existing.issued_at)) return respond([], 403);
      const row = { ...existing, ...body, id: existing?.id ?? randomUUID(), issued_at: body.issued_at ?? null, updated_at: new Date().toISOString() };
      if (existing) Object.assign(existing, row); else records.unshift(row);
      return respond(single ? row : [row], req.method === "POST" ? 201 : 200);
    }
    const matches = records.filter(({ id, project_id }) => (!eq("id") || id === eq("id")) && (!eq("project_id") || project_id === eq("project_id")));
    return respond(single ? (matches[0] ?? null) : matches);
  }
  return respond([]);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const fakeUrl = `http://127.0.0.1:${server.address().port}`;
const port = 3028;
const origin = `http://127.0.0.1:${port}`;
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(port)], {
  env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: fakeUrl, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-key", NEXT_TELEMETRY_DISABLED: "1" },
  stdio: ["ignore", "pipe", "pipe"]
});
let browser, page;
let log = "";
next.stdout.on("data", (chunk) => { log += chunk; });
next.stderr.on("data", (chunk) => { log += chunk; });
async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (next.exitCode !== null) throw new Error(log);
    if (log.includes("Ready in")) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(log);
}
async function assertNoOverflow(page) {
  const layout = await page.evaluate(() => {
    const region = document.querySelector('[aria-label="Project quotations"]');
    return {
      viewport: window.innerWidth, document: document.documentElement.scrollWidth,
      region: Math.round(region?.getBoundingClientRect().right ?? 0),
      children: region ? [...region.querySelectorAll("*")].filter((el) => {
        const bounds = el.getBoundingClientRect();
        return bounds.width > 2 && bounds.right > window.innerWidth + 1;
      }).slice(0, 10).map((el) => [el.tagName, el.className, Math.round(el.getBoundingClientRect().right)]) : []
    };
  });
  assert.ok(layout.document <= layout.viewport + 1 && layout.region <= layout.viewport + 1 && !layout.children.length, JSON.stringify(layout));
}
try {
  await waitForServer();
  await mkdir("outputs/quotation-qa", { recursive: true });
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, reducedMotion: "reduce" });
  await context.addCookies([{ name: "active_company_id", value: group, url: origin }]);
  await context.addInitScript(({ session: testSession, host }) => localStorage.setItem(`sb-${host}-auth-token`, JSON.stringify(testSession)), { session, host: new URL(fakeUrl).hostname.split(".")[0] });
  page = await context.newPage();
  page.setDefaultTimeout(40_000);
  await page.goto(`${origin}/quotation-templates`);
  await page.getByRole("button", { name: "New template" }).click();
  await page.getByLabel("Template name").fill("Test remedial template");
  await page.getByRole("combobox", { name: /Costing module/ }).selectOption("remedial");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Work description library" }).click();
  await page.getByRole("button", { name: "New work description" }).click();
  await page.getByLabel("Library name").fill("Type 3 test wording");
  await page.getByLabel("Add when selected").selectOption("Type 3");
  await page.getByLabel("Section heading").fill("Type 3 project repair");
  await page.getByLabel("Description", { exact: true }).fill("Repair the agreed joint edges.");
  await page.locator("input[type=file]").setInputFiles("public/cogri-group-logo.png");
  await page.getByRole("img", { name: "Type 3 project repair image 1" }).waitFor();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved.", { exact: true }).waitFor();
  await page.goto(`${origin}/projects/fixture-project`);
  const quote = page.getByRole("region", { name: "Project quotations" });
  await quote.getByRole("button", { name: "Create quotation" }).click();
  await quote.getByLabel("Client contact").fill("Test Contact");
  await quote.getByRole("button", { name: /Sections/ }).first().click();
  await quote.getByRole("button", { name: /Type 3 project repair From costing/ }).click();
  await quote.getByLabel("Description").fill("Quote-specific repair wording.");
  await quote.getByRole("button", { name: "Restore original" }).click();
  assert.equal(await quote.getByLabel("Description").inputValue(), "Repair the agreed joint edges.");
  await quote.getByRole("button", { name: "Remove Type 3 project repair" }).click();
  await quote.getByRole("button", { name: "Restore Type 3 project repair" }).click();
  await quote.getByLabel("Description").fill("Quote-specific repair wording.");
  await quote.locator("input[type=file]").first().setInputFiles("public/face-logo.png");
  await quote.getByRole("img", { name: "Type 3 project repair image 1" }).waitFor();
  await quote.getByText("Preparing image...", { exact: true }).waitFor({ state: "hidden" });
  await assertNoOverflow(page);
  await quote.screenshot({ path: "outputs/quotation-qa/desktop-builder.png" });
  await quote.getByRole("button", { name: "Save draft" }).click();
  await quote.getByText("Quotation draft saved.").waitFor();
  assert.equal(quotationRows[0].content.source.revisionId, "rv-b");
  assert.notEqual(quotationRows[0].content.sections.find(({ trigger }) => trigger?.key === "Type 3").images[0], library[0].content.section.images[0]);
  assert.equal(library[0].content.section.body, "Repair the agreed joint edges.");
  await page.reload();
  assert.equal(await quote.getByLabel("Client contact").inputValue(), "Test Contact");
  await quote.getByRole("button", { name: /4\. Preview/ }).click();
  await quote.getByText("Quote-specific repair wording.").waitFor();
  for (const [label, ext, signature] of [["Download PDF", "pdf", "%PDF-"], ["Download Word", "docx", "PK"]]) {
    const [download] = await Promise.all([page.waitForEvent("download"), quote.getByRole("button", { name: label }).click()]);
    const filename = `outputs/quotation-qa/fixture.${ext}`;
    await download.saveAs(filename);
    assert.ok((await readFile(filename)).subarray(0, signature.length).equals(Buffer.from(signature)));
  }
  await quote.getByRole("button", { name: "Record as issued" }).click();
  await quote.getByRole("button", { name: "Confirm issue" }).click();
  await quote.getByText("Issued quotation saved and locked.").waitFor();
  assert.equal(await quote.getByLabel("Client contact").count(), 0);
  await page.reload();
  await quote.getByText("Quote-specific repair wording.").waitFor();
  assert.equal(await quote.getByRole("button", { name: "Record as issued" }).count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await assertNoOverflow(page);
  await quote.screenshot({ path: "outputs/quotation-qa/mobile-preview.png", animations: "disabled" });
  const response = await context.request.get(`${origin}/api/quotations/export?id=${quotationRows[0].id}&company=${group}`);
  assert.equal(response.status(), 401);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${origin}/projects/fixture-legacy-survey`);
  const legacy = page.getByRole("region", { name: "Project quotations" });
  await legacy.getByRole("button", { name: "Create quotation" }).click();
  await legacy.getByRole("button", { name: "Save draft" }).click();
  await legacy.getByText("Quotation draft saved.", { exact: true }).waitFor();
  assert.equal(quotationRows[0].content.source.revision, "B");
  assert.equal(quotationRows[0].content.price.total, 1495.5);
  assert.equal(Object.hasOwn(surveyInputs.survey, "selectedTests"), false);
  console.log("PASS legacy AutoStore revision creates and saves a quotation at the saved price");
  await page.goto(`${origin}/quotation-templates`);
  await page.getByRole("heading", { name: "Quotation templates", exact: true }).waitFor();
  await page.locator("select.command-select").selectOption(other);
  await page.getByRole("heading", { name: "Quotation templates unavailable" }).waitFor();
  console.log("PASS quotation admin, scope assembly, image replacement, draft reopen, PDF/DOCX download, immutable issue UI, mobile and disabled access");
} catch (error) {
  console.error(log);
  if (page) console.error((await page.locator("body").innerText().catch(() => "")).slice(0, 2500));
  throw error;
} finally {
  if (browser) await browser.close();
  next.kill();
  server.closeAllConnections();
  server.close();
}
