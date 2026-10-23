import { describe, expect, it } from "vitest";
import { calculatePL, defaultActuals } from "@/lib/calculations";
import { calculateSurveyDayRequirement, calculateSurveyProject, calculateSurveySiteDays } from "@/lib/costing/survey/calculations";
import { createEmptySurveyInput, defaultSurveyRates, normaliseSurveyInput, normaliseSurveyRates } from "@/lib/costing/survey/defaults";
import { createSurveyProjectInput } from "@/lib/costing/survey/project";
import { defaultCompanies, distanceRateUnit, distanceUnitCopy } from "@/lib/company";
import { projectToRow, rowToProject } from "@/lib/storage";
import { defaultRates } from "@/lib/rates";
import type { ProjectRecord } from "@/lib/types";
import { changeSurveyType, defaultSurveyVehicleCount, surveyFields } from "@/lib/costing/survey/rules";
import { buildHandoverSummary } from "@/lib/handover";

function inHouseSurvey() {
  return {
    ...createEmptySurveyInput("EUR", "km"),
    projectReference: "SUR-001",
    client: "Example Client",
    location: "Berlin",
    autoStoreArea: 6500,
    surveyorsOnSite: 1,
    numberOfProfs: 1,
    hotelRequired: true,
    weekendDaysWorked: 1,
    weekendDaysNotWorked: 1,
    primaryOfficeDistanceOneWay: 650,
    driveTimeOneWayDays: 1,
    numberOfCars: 1,
    surveyReport: true
  };
}

describe("separate Survey costing module", () => {
  it("starts a blank Survey project with zero quantities and zero cost", () => {
    const input = createEmptySurveyInput("EUR", "km");
    const result = calculateSurveyProject(input, defaultSurveyRates);
    expect(input.surveyorsOnSite).toBe(0);
    expect(input.numberOfProfs).toBe(0);
    expect(input.selectedEquipment).toEqual([]);
    expect(input.subcontractSurveyCost).toBe(0);
    expect(result.siteDays).toBe(0);
    expect(result.proposalTotal).toBe(0);
    expect(result.budgetCost).toBe(0);
    expect(result.bdmBonusBudget).toBe(0);
  });

  it("calculates site days from company-admin daily outputs", () => {
    const input = inHouseSurvey();
    expect(calculateSurveyProject(input, defaultSurveyRates).siteDays).toBe(7);
    expect(calculateSurveyProject(input, { ...defaultSurveyRates, dailyOutputAutoStoreArea: 2000 }).siteDays).toBe(4);
  });

  it("allows rounded calculated Survey days to be overridden with whole site days", () => {
    const input = { ...inHouseSurvey(), autoStoreArea: 1100 };
    expect(calculateSurveyDayRequirement(input, defaultSurveyRates)).toBe(1.1);
    expect(calculateSurveySiteDays(input, defaultSurveyRates)).toBe(2);
    const automatic = calculateSurveyProject(input, defaultSurveyRates);
    const overridden = calculateSurveyProject({ ...input, siteDaysOverride: 1 }, defaultSurveyRates);
    expect(automatic.siteDays).toBe(2);
    expect(overridden.survey?.calculatedSiteDays).toBe(2);
    expect(overridden.survey?.calculatedDayRequirement).toBe(1.1);
    expect(overridden.survey?.siteDaysOverridden).toBe(true);
    expect(overridden.siteDays).toBe(1);
    expect(overridden.proposalLines.find((line) => line.item === "Surveyor")?.quantity).toBe(1);
  });

  it("uses the company-standard quantity fields for each survey type", () => {
    expect(surveyFields.AutoStore).toEqual(["autoStoreArea"]);
    expect(surveyFields.Fmin).toEqual(["fminRuns"]);
    expect(surveyFields.Exotec).toEqual(["exotecRuns", "exotecArea"]);
    expect(surveyFields.Robotics).toEqual(["roboticsArea", "fminRuns"]);
    expect(surveyFields["Level Survey Only"]).toEqual(["levelSurveyArea"]);
    expect(surveyFields["Prof Runs Only"]).toEqual(["profRunsOnly"]);
    expect(surveyFields.Bespoke).toHaveLength(7);
  });

  it("clears old scope quantities when the survey type changes", () => {
    const changed = changeSurveyType({ ...inHouseSurvey(), fminRuns: 1200, exotecArea: 5000, siteDaysOverride: 3 }, "Fmin");
    expect(changed.surveyType).toBe("Fmin");
    expect(changed.autoStoreArea).toBe(0);
    expect(changed.fminRuns).toBe(0);
    expect(changed.exotecArea).toBe(0);
    expect(changed.siteDaysOverride).toBeNull();
  });

  it("ignores stale quantities that do not belong to the selected survey type", () => {
    const input = { ...inHouseSurvey(), surveyType: "AutoStore" as const, fminRuns: 9000, exotecArea: 12000 };
    expect(calculateSurveyProject(input, defaultSurveyRates).siteDays).toBe(7);
  });

  it("uses budget plus markup to calculate proposal values", () => {
    const result = calculateSurveyProject(inHouseSurvey(), defaultSurveyRates);
    const surveyor = result.proposalLines.find((line) => line.item === "Surveyor")!;
    expect(surveyor.cost).toBe(3850);
    expect(surveyor.total).toBe(8400);
    expect(surveyor.total).toBeCloseTo(surveyor.cost * (1 + defaultSurveyRates.surveyorMarkup), 2);
    expect(result.budgetMarkup).toBeGreaterThan(0);
  });

  it("converts company admin rates into the quote currency once and reports company totals", () => {
    const baseline = calculateSurveyProject(inHouseSurvey(), defaultSurveyRates);
    const converted = calculateSurveyProject({
      ...inHouseSurvey(),
      quoteCurrency: "PLN",
      exchangeRateToCompanyCurrency: 2,
      exchangeRateToGroupCurrency: 3,
      exchangeRateLockedAt: "2026-10-05T09:00:00.000Z"
    }, defaultSurveyRates);

    expect(converted.budgetCost).toBeCloseTo(baseline.budgetCost / 2, 6);
    expect(Math.abs(converted.proposalTotal - baseline.proposalTotal / 2)).toBeLessThanOrEqual(0.01);
    expect(converted.budgetCompanyCurrency).toBeCloseTo(baseline.budgetCost, 6);
    expect(Math.abs(converted.proposalCompanyCurrency - baseline.proposalTotal)).toBeLessThan(0.011);
    expect(converted.proposalGroupCurrency).toBeCloseTo(converted.proposalTotal * 3, 6);
  });

  it("keeps project-entered subcontract prices in the quote currency", () => {
    const input = {
      ...createEmptySurveyInput("PLN", "km"),
      autoStoreArea: 1000,
      surveyorSupply: "Subcontracted" as const,
      subcontractSurveyCost: 5000,
      subcontractSurveyMarkup: 0.3,
      exchangeRateToCompanyCurrency: 2,
      exchangeRateToGroupCurrency: 3
    };
    const result = calculateSurveyProject(input, defaultSurveyRates);
    const subcontract = result.proposalLines.find((line) => line.item === "Subcontracted Survey Package")!;

    expect(subcontract.cost).toBe(5000);
    expect(subcontract.total).toBe(6500);
    expect(result.budgetCompanyCurrency).toBe(10000);
    expect(result.proposalCompanyCurrency).toBe(13000);
  });

  it("defaults legacy Survey exchange rates to one without changing historical values", () => {
    const legacy = createEmptySurveyInput("EUR", "km") as Partial<ReturnType<typeof createEmptySurveyInput>>;
    delete legacy.exchangeRateToCompanyCurrency;
    delete legacy.exchangeRateToGroupCurrency;
    const normalised = normaliseSurveyInput(legacy);
    expect(normalised.exchangeRateToCompanyCurrency).toBe(1);
    expect(normalised.exchangeRateToGroupCurrency).toBe(1);
  });

  it("prices multiple catalogue equipment quantities per site day or deployment", () => {
    const rates = normaliseSurveyRates({
      ...defaultSurveyRates,
      equipmentCatalog: [
        { id: "level-kit", name: "Level Survey Kit", purchaseCost: 10000, recoveryUnits: 200, budgetRate: 50, markup: 0.3, chargingBasis: "site_day", active: true, checklistNotes: "Include tripod" },
        { id: "scanner", name: "Scanner", purchaseCost: 20000, recoveryUnits: 100, budgetRate: 200, markup: 0.25, chargingBasis: "deployment", active: true, checklistNotes: "Confirm calibration" }
      ]
    });
    const input = { ...inHouseSurvey(), numberOfProfs: 0, selectedEquipment: [{ equipmentId: "level-kit", quantity: 2 }, { equipmentId: "scanner", quantity: 3 }] };
    const result = calculateSurveyProject(input, rates);
    const levelKit = result.proposalLines.find((line) => line.item === "Level Survey Kit")!;
    const scanner = result.proposalLines.find((line) => line.item === "Scanner")!;
    expect(result.siteDays).toBe(7);
    expect(levelKit.quantity).toBe(14);
    expect(levelKit.cost).toBe(700);
    expect(levelKit.total).toBe(910);
    expect(scanner.quantity).toBe(3);
    expect(scanner.cost).toBe(600);
    expect(scanner.total).toBe(750);
  });

  it("uses the project duration for catalogue equipment until an equipment-day override is entered", () => {
    const rates = normaliseSurveyRates({ ...defaultSurveyRates, equipmentCatalog: [{ id: "level-kit", name: "Level Survey Kit", purchaseCost: 10000, recoveryUnits: 200, budgetRate: 50, markup: 0.3, chargingBasis: "site_day", active: true, checklistNotes: "" }] });
    const fullProgramme = calculateSurveyProject({ ...inHouseSurvey(), numberOfProfs: 0, selectedEquipment: [{ equipmentId: "level-kit", quantity: 2, siteDaysOverride: null }] }, rates);
    const limitedUse = calculateSurveyProject({ ...inHouseSurvey(), numberOfProfs: 0, selectedEquipment: [{ equipmentId: "level-kit", quantity: 2, siteDaysOverride: 2 }] }, rates);
    expect(fullProgramme.proposalLines.find((line) => line.item === "Level Survey Kit")?.quantity).toBe(14);
    expect(limitedUse.proposalLines.find((line) => line.item === "Level Survey Kit")?.quantity).toBe(4);
    expect(limitedUse.proposalLines.find((line) => line.item === "Level Survey Kit")?.total).toBe(260);
  });

  it("adds test programme time to the calculated survey days", () => {
    const base = inHouseSurvey();
    const withTest = { ...base, selectedTests: [{ testId: "abrasion-resistance", quantity: 1, equipmentDays: 2, additionalSiteDays: 1.25, visitMode: "survey_visit" as const }] };
    expect(calculateSurveyDayRequirement(withTest, defaultSurveyRates)).toBe(calculateSurveyDayRequirement(base, defaultSurveyRates) + 1.25);
    expect(calculateSurveyProject(withTest, defaultSurveyRates).siteDays).toBe(8);
  });

  it("keeps catalogue equipment, reports and additional costs out of mobilisation", () => {
    const rates = normaliseSurveyRates({ ...defaultSurveyRates, equipmentCatalog: [{ id: "level-kit", name: "Level Survey Kit", purchaseCost: 10000, recoveryUnits: 200, budgetRate: 50, markup: 0.3, chargingBasis: "site_day", active: true, checklistNotes: "" }] });
    const input = {
      ...createEmptySurveyInput("EUR", "km"),
      projectReference: "SUR-MOB",
      client: "Client",
      location: "Site",
      autoStoreArea: 1000,
      surveyorsOnSite: 1,
      selectedEquipment: [{ equipmentId: "level-kit", quantity: 1 }],
      surveyReport: true,
      additionalItems: [{ id: "extra", name: "Direct fee", rate: 100, unit: "item", quantity: 1, markup: 0.2, plCategory: "Equipment" as const }]
    };
    const result = calculateSurveyProject(input, rates);
    expect(result.mobilisationRate).toBe(0);
    expect(result.mobilisationBudget).toBe(0);
    expect(result.proposalLines.find((line) => line.item === "Level Survey Kit")?.costKind).toBe("operating");
    expect(result.proposalLines.find((line) => line.item === "Engineering Report")?.costKind).toBe("operating");
  });

  it("preserves the historical profiler total until an old project is deliberately changed", () => {
    const legacy = calculateSurveyProject({ ...inHouseSurvey(), numberOfProfs: 2, selectedEquipment: [] }, defaultSurveyRates);
    const catalogue = calculateSurveyProject({ ...inHouseSurvey(), numberOfProfs: 0, selectedEquipment: [{ equipmentId: "profiler-equipment", quantity: 2 }] }, defaultSurveyRates);
    expect(legacy.proposalLines.find((line) => line.item === "Equipment Rental")?.total).toBe(3024);
    expect(catalogue.proposalLines.find((line) => line.item === "Profiler Equipment")?.total).toBe(3024);
    expect(catalogue.proposalTotal).toBe(legacy.proposalTotal);
    expect(catalogue.budgetCost).toBe(legacy.budgetCost);
  });

  it("defaults a drive journey to one vehicle without overwriting a manual choice", () => {
    const blank = createEmptySurveyInput("EUR", "km");
    expect(defaultSurveyVehicleCount(blank, 100, 0)).toBe(1);
    expect(defaultSurveyVehicleCount({ ...blank, numberOfCars: 2 }, 100, 0)).toBe(2);
    expect(defaultSurveyVehicleCount({ ...blank, numberOfCarsOverridden: true }, 100, 0)).toBe(0);
    expect(defaultSurveyVehicleCount({ ...blank, travelMode: "Fly" }, 100, 0)).toBe(0);
  });

  it("adds selected equipment quantities and notes to the PM handover checks", () => {
    const rates = normaliseSurveyRates({ ...defaultSurveyRates, equipmentCatalog: [{ id: "level-kit", name: "Level Survey Kit", purchaseCost: 10000, recoveryUnits: 200, budgetRate: 50, markup: 0.3, chargingBasis: "site_day", active: true, checklistNotes: "Include tripod and charger" }] });
    const inputs = createSurveyProjectInput("EUR", "km", { ...inHouseSurvey(), numberOfProfs: 0, selectedEquipment: [{ equipmentId: "level-kit", quantity: 2 }] });
    const project: ProjectRecord = { id: "equipment-handover", companyId: "face", createdAt: "2026-09-29T00:00:00.000Z", status: "Costing Complete", accountsStatus: "Not Required", inputs, calculations: calculateSurveyProject(inputs.survey!, rates), rateSnapshot: { ...defaultRates, surveyRates: rates } };
    expect(buildHandoverSummary(project).actions).toContain("Confirm 2 x Level Survey Kit - Include tripod and charger");
  });

  it("prices shared catalogue tests with their own delivery and P&L treatment", () => {
    const rates = normaliseSurveyRates({ ...defaultSurveyRates, testCatalog: [
      { id: "abrasion", name: "Abrasion", description: "", budgetRate: 150, markup: 0.2, chargingBasis: "each", delivery: "internal", plCategory: "Labour", active: true, checklistNotes: "Take test kit", equipmentId: null, reportBudgetRate: 0, reportMarkup: 0 },
      { id: "friction", name: "Friction", description: "", budgetRate: 400, markup: 0.25, chargingBasis: "fixed", delivery: "subcontract", plCategory: "Subcontract", active: true, checklistNotes: "", equipmentId: null, reportBudgetRate: 0, reportMarkup: 0 }
    ] });
    const result = calculateSurveyProject({ ...inHouseSurvey(), selectedTests: [
      { testId: "abrasion", quantity: 3, visitMode: "survey_visit" },
      { testId: "friction", quantity: 9, visitMode: "standalone_visit" }
    ] }, rates);
    const abrasion = result.proposalLines.find((line) => line.item === "Test - Abrasion");
    const friction = result.proposalLines.find((line) => line.item === "Test - Friction");
    expect(abrasion).toMatchObject({ quantity: 3, cost: 450, total: 540, plCategory: "Labour" });
    expect(friction).toMatchObject({ quantity: 1, cost: 400, total: 500, plCategory: "Subcontract" });
  });

  it("pools activity-test equipment by its longest required duration and prices reporting separately", () => {
    const rates = normaliseSurveyRates({ ...defaultSurveyRates,
      equipmentCatalog: [{ id: "test-kit", name: "Test Kit", purchaseCost: 0, recoveryUnits: 0, budgetRate: 100, markup: 0.2, chargingBasis: "site_day", active: true, checklistNotes: "" }],
      testCatalog: [{ id: "abrasion", name: "Abrasion", description: "", budgetRate: 0, markup: 0, chargingBasis: "each", delivery: "internal", plCategory: "Labour", active: true, checklistNotes: "", equipmentId: "test-kit", reportBudgetRate: 200, reportMarkup: 0.25 }]
    });
    const result = calculateSurveyProject({ ...inHouseSurvey(), selectedEquipment: [{ equipmentId: "test-kit", quantity: 1, siteDaysOverride: 2 }], selectedTests: [{ testId: "abrasion", quantity: 1, pricingModel: "activity", equipmentDays: 5, additionalSiteDays: 1, visitMode: "survey_visit" }] }, rates);
    expect(result.proposalLines.find((line) => line.item === "Test Kit")).toMatchObject({ quantity: 5, cost: 500, total: 600 });
    expect(result.proposalLines.find((line) => line.item === "Test analysis & report - Abrasion")).toMatchObject({ quantity: 1, cost: 200, total: 250, plCategory: "Labour" });
  });

  it("replaces the complete surveyor package when subcontracted and applies markup", () => {
    const input = { ...inHouseSurvey(), surveyorSupply: "Subcontracted" as const, subcontractSurveyCost: 5000, subcontractSurveyMarkup: 0.3 };
    const result = calculateSurveyProject(input, defaultSurveyRates);
    expect(result.proposalLines.find((line) => line.item === "Subcontracted Survey Package")?.total).toBe(6500);
    expect(result.budgetLines.find((line) => line.item === "Subcontracted Survey Package")?.total).toBe(5000);
    for (const item of ["Surveyor", "Surveyor Travel", "Surveyor Hotel", "Surveyor Subsistence", "Kilometres", "Company Car"]) {
      expect(result.proposalLines.find((line) => line.item === item)?.quantity ?? 0, item).toBe(0);
    }
  });

  it("ignores hidden travel values for a subcontract-only survey package", () => {
    const input = { ...inHouseSurvey(), surveyorSupply: "Subcontracted" as const, subcontractSurveyCost: 5000, subcontractSurveyMarkup: 0.3, travelMode: "Fly" as const, additionalFlights: 4, airportTransport: "Uber" as const };
    const result = calculateSurveyProject(input, defaultSurveyRates);
    for (const item of ["Return Flight", "Return Airport Transfer", "Airport Parking", "Surveyor Hotel", "Surveyor Subsistence", "Company Car", "Car Rental"]) {
      expect(result.proposalLines.find((line) => line.item === item)?.quantity ?? 0, item).toBe(0);
    }
  });

  it("does not charge flight or airport inputs while Drive is selected", () => {
    const input = { ...inHouseSurvey(), travelMode: "Drive" as const, additionalFlights: 3, airportTransport: "Uber" as const };
    const result = calculateSurveyProject(input, defaultSurveyRates);
    expect(result.proposalLines.find((line) => line.item === "Return Flight")?.quantity).toBe(0);
    expect(result.proposalLines.find((line) => line.item === "Return Airport Transfer")?.quantity).toBe(0);
  });

  it("adds Project Manager labour and logistics independently of a subcontract package", () => {
    const input = { ...inHouseSurvey(), travelPattern: "stay_on_site" as const, surveyorSupply: "Subcontracted" as const, subcontractSurveyCost: 5000, subcontractSurveyMarkup: 0.3, projectManagerRequired: true };
    const result = calculateSurveyProject(input, defaultSurveyRates);
    expect(result.proposalLines.find((line) => line.item === "Project Manager")?.quantity).toBe(7);
    expect(result.proposalLines.find((line) => line.item === "Project Manager Travel")?.quantity).toBe(2);
    expect(result.proposalLines.find((line) => line.item === "Project Manager Hotel")?.quantity).toBe(9);
    expect(result.proposalLines.find((line) => line.item === "Kilometres")?.quantity).toBe(1300);
  });

  it("retains the company's selected distance unit in the project and costing lines", () => {
    const milesInput = { ...inHouseSurvey(), distanceUnit: "miles" as const };
    const projectInput = createSurveyProjectInput("GBP", "miles", milesInput);
    const result = calculateSurveyProject(projectInput.survey!, defaultSurveyRates);
    expect(projectInput.distanceUnit).toBe("miles");
    expect(projectInput.survey?.distanceUnit).toBe("miles");
    expect(result.proposalLines.find((line) => line.item === "Mileage")?.unit).toBe("mile");
    expect(distanceRateUnit("km")).toBe("km");
    expect(distanceUnitCopy("miles").plural).toBe("miles");
  });

  it("snapshots and applies the company's office journey configuration", () => {
    const oneOffice = { ...inHouseSurvey(), travelPattern: "stay_on_site" as const, officeCount: 1 as const, primaryOfficeDistanceOneWay: 120, secondaryOfficeDistanceOneWay: 0 };
    const twoOffices = { ...inHouseSurvey(), travelPattern: "stay_on_site" as const, officeCount: 2 as const, primaryOfficeDistanceOneWay: 120, secondaryOfficeDistanceOneWay: 180 };
    expect(calculateSurveyProject(oneOffice, defaultSurveyRates).survey?.chargeableDistance).toBe(240);
    expect(calculateSurveyProject(twoOffices, defaultSurveyRates).survey?.chargeableDistance).toBe(300);
    expect(createSurveyProjectInput("EUR", "km", undefined, 2).survey?.officeCount).toBe(2);
  });

  it("defaults new surveys to four-day return-home blocks and prices every round trip", () => {
    const input = { ...inHouseSurvey(), autoStoreArea: 8000, weekendDaysNotWorked: 2, travelPattern: "return_home" as const, siteDaysPerTrip: 4 };
    const result = calculateSurveyProject(input, defaultSurveyRates);
    expect(result.siteDays).toBe(8);
    expect(result.survey).toMatchObject({ travelPattern: "return_home", roundTrips: 2, travelDaysPerPerson: 4, hotelNightsPerPerson: 10, subsistenceDaysPerPerson: 10 });
    expect(result.proposalLines.find((line) => line.item === "Surveyor Travel")?.quantity).toBe(4);
    expect(result.proposalLines.find((line) => line.item === "Kilometres")?.quantity).toBe(2600);
    expect(result.proposalLines.find((line) => line.item === "Surveyor Hotel")?.quantity).toBe(10);
    expect(result.proposalLines.find((line) => line.item === "Surveyor Subsistence")?.quantity).toBe(10);
  });

  it("keeps a team near site through non-working weekend days when selected", () => {
    const input = { ...inHouseSurvey(), autoStoreArea: 8000, weekendDaysNotWorked: 2, travelPattern: "stay_on_site" as const };
    const result = calculateSurveyProject(input, defaultSurveyRates);
    expect(result.survey).toMatchObject({ travelPattern: "stay_on_site", roundTrips: 1, travelDaysPerPerson: 2, hotelNightsPerPerson: 11, subsistenceDaysPerPerson: 11 });
    expect(result.proposalLines.find((line) => line.item === "Kilometres")?.quantity).toBe(1300);
  });

  it("uses manually entered round trips and highlights changed travel-stay quantities", () => {
    const input = { ...inHouseSurvey(), autoStoreArea: 10000, travelPattern: "custom" as const, roundTripsOverride: 3, hotelNightsPerPersonOverride: 9, subsistenceDaysPerPersonOverride: 8 };
    const result = calculateSurveyProject(input, defaultSurveyRates);
    expect(result.siteDays).toBe(10);
    expect(result.survey).toMatchObject({ roundTrips: 3, travelDaysPerPerson: 6, calculatedHotelNightsPerPerson: 13, hotelNightsPerPerson: 9, hotelNightsPerPersonOverridden: true, calculatedSubsistenceDaysPerPerson: 13, subsistenceDaysPerPerson: 8, subsistenceDaysPerPersonOverridden: true });
    expect(result.proposalLines.find((line) => line.item === "Kilometres")?.quantity).toBe(3900);
  });

  it("preserves the original one-trip travel calculation for saved surveys without the new fields", () => {
    const legacy = { ...inHouseSurvey() } as Partial<ReturnType<typeof createEmptySurveyInput>>;
    delete legacy.travelPattern;
    delete legacy.siteDaysPerTrip;
    delete legacy.roundTripsOverride;
    delete legacy.hotelNightsPerPersonOverride;
    delete legacy.subsistenceDaysPerPersonOverride;
    const restored = normaliseSurveyInput(legacy);
    const result = calculateSurveyProject(restored, defaultSurveyRates);
    expect(restored.travelPattern).toBe("legacy");
    expect(result.survey).toMatchObject({ roundTrips: 1, travelDaysPerPerson: 2, hotelNightsPerPerson: 9 });
    expect(result.proposalLines.find((line) => line.item === "Kilometres")?.quantity).toBe(1300);
  });

  it("keeps Survey and Remedial defaults separate", () => {
    const projectInput = createSurveyProjectInput("EUR", "km");
    expect(projectInput.costingModule).toBe("survey");
    expect(projectInput.includeGrinding).toBe(false);
    expect(projectInput.includeScreeding).toBe(false);
    expect(projectInput.includeRepairs).toBe(false);
  });

  it("serialises and reloads a Survey rate/input snapshot without becoming Remedial", () => {
    const inputs = createSurveyProjectInput("EUR", "km", inHouseSurvey());
    const calculations = calculateSurveyProject(inputs.survey!, defaultSurveyRates);
    const project: ProjectRecord = { id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", companyId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", createdAt: "2026-08-19T00:00:00.000Z", status: "Draft", accountsStatus: "Not Required", inputs, calculations, rateSnapshot: { ...defaultRates, surveyRates: defaultSurveyRates }, revisions: [], notes: [], changeLog: [], timeEntries: [{ id: "time-1", projectId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", date: "2026-08-19", person: "Tester", role: "Surveyor", workType: "Survey", hours: 8, rate: 50, approved: false, notes: "Trial", createdAt: "2026-08-19T12:00:00.000Z" }] };
    const row = projectToRow(project, "cccccccc-cccc-cccc-cccc-cccccccccccc");
    const reopened = rowToProject(row);
    expect(reopened.inputs.costingModule).toBe("survey");
    expect(reopened.inputs.survey?.autoStoreArea).toBe(6500);
    expect(reopened.rateSnapshot?.surveyRates?.surveyorBudgetDayRate).toBe(550);
    expect(reopened.calculations.costingModule).toBe("survey");
    expect(reopened.calculations.mobilisationRate).toBe(calculations.mobilisationRate);
    expect(reopened.timeEntries?.[0].workType).toBe("Survey");
  });

  it("shows separate Surveyor, Project Manager and Labourer P&L rows rolled into Labour", () => {
    const calculations = calculateSurveyProject({ ...inHouseSurvey(), projectManagerRequired: true, labourerRequired: true, numberOfLabourers: 1 }, defaultSurveyRates);
    const actuals = { ...defaultActuals(calculations), surveyorInternal: 4000, projectManagerInternal: 2000, labourerInternal: 1000 };
    const summary = calculatePL(calculations, actuals);
    expect(summary.rows.find((row) => row.item === "Surveyor")?.actual).toBe(4000);
    expect(summary.rows.find((row) => row.item === "Project Manager")?.actual).toBe(2000);
    expect(summary.rows.find((row) => row.item === "Labourer")?.actual).toBe(1000);
    expect(summary.actualCost).toBeGreaterThanOrEqual(7000);
  });

  it("gives the first two companies both module-compatible distance defaults", () => {
    expect(defaultCompanies.find((company) => company.name === "CoGri Group")?.distanceUnit).toBe("miles");
    expect(defaultCompanies.find((company) => company.name === "Face GmbH")?.distanceUnit).toBe("km");
  });
});
