import type { Line, PLCategory, ProjectCalculations, Section } from "../../types";
import { distanceRateUnit } from "../../company";
import { defaultSurveyRates, normaliseSurveyRates } from "./defaults";
import type { SurveyAdminRates, SurveyCalculationResult, SurveyInput } from "./types";
import { isSurveyQuantityActive } from "./rules";
import { officeJourneyDistance } from "../../travel";

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const safe = (value: number) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
const output = (value: number, fallback: number) => value > 0 ? value : fallback;

const monetaryRateKeys: Array<keyof SurveyAdminRates> = [
  "surveyorBudgetDayRate", "surveyorTravelBudgetDayRate", "labourerBudgetDayRate", "labourerTravelBudgetDayRate",
  "projectManagerBudgetDayRate", "projectManagerTravelBudgetDayRate", "weekendBudgetDayRate", "distanceBudgetRate",
  "returnFlightBudgetRate", "airportUberBudgetRate", "airportParkingBudgetDayRate", "hotelBudgetNightRate",
  "equipmentShippingBudgetRate", "companyCarBudgetDayRate", "carRentalBudgetDayRate", "equipmentRentalBudgetDayRate",
  "subsistenceBudgetDayRate", "engineeringReportBudgetRate", "errorPlanBudgetRate", "standbySurveyorBudgetDayRate",
  "standbyLabourerBudgetDayRate", "standbySubsistenceBudgetDayRate", "qaAssistedAnalysisReportBudgetRate"
];

export function surveyRatesInQuoteCurrency(savedRates: Partial<SurveyAdminRates> | undefined, companyCurrencyPerQuoteCurrency: number) {
  const rates = normaliseSurveyRates(savedRates);
  const divisor = Number(companyCurrencyPerQuoteCurrency) > 0 ? Number(companyCurrencyPerQuoteCurrency) : 1;
  const converted = { ...rates } as SurveyAdminRates;
  monetaryRateKeys.forEach((key) => {
    (converted[key] as number) = (rates[key] as number) / divisor;
  });
  converted.equipmentCatalog = rates.equipmentCatalog.map((item) => ({ ...item, budgetRate: item.budgetRate / divisor }));
  converted.testCatalog = rates.testCatalog.map((item) => ({ ...item, budgetRate: item.budgetRate / divisor }));
  return converted;
}

function rawSurveyDays(input: SurveyInput, rates: SurveyAdminRates) {
  const testDays = input.selectedTests.reduce((sum, selection) => sum + safe(selection.additionalSiteDays ?? 0), 0);
  return (isSurveyQuantityActive(input.surveyType, "autoStoreArea") ? safe(input.autoStoreArea) / output(rates.dailyOutputAutoStoreArea, defaultSurveyRates.dailyOutputAutoStoreArea) : 0)
    + (isSurveyQuantityActive(input.surveyType, "fminRuns") ? safe(input.fminRuns) / output(rates.dailyOutputFminRuns, defaultSurveyRates.dailyOutputFminRuns) : 0)
    + (isSurveyQuantityActive(input.surveyType, "exotecRuns") ? safe(input.exotecRuns) / output(rates.dailyOutputExotecRuns, defaultSurveyRates.dailyOutputExotecRuns) : 0)
    + (isSurveyQuantityActive(input.surveyType, "exotecArea") ? safe(input.exotecArea) / output(rates.dailyOutputExotecArea, defaultSurveyRates.dailyOutputExotecArea) : 0)
    + (isSurveyQuantityActive(input.surveyType, "roboticsArea") ? safe(input.roboticsArea) / output(rates.dailyOutputRoboticsArea, defaultSurveyRates.dailyOutputRoboticsArea) : 0)
    + (isSurveyQuantityActive(input.surveyType, "levelSurveyArea") ? safe(input.levelSurveyArea) / output(rates.dailyOutputLevelSurveyArea, defaultSurveyRates.dailyOutputLevelSurveyArea) : 0)
    + (isSurveyQuantityActive(input.surveyType, "profRunsOnly") ? safe(input.profRunsOnly) / output(rates.dailyOutputProfRunsOnly, defaultSurveyRates.dailyOutputProfRunsOnly) : 0)
    + safe(input.additionalDays)
    + testDays;
}

export function calculateSurveyDayRequirement(input: SurveyInput, rates?: Partial<SurveyAdminRates>) {
  const merged = normaliseSurveyRates(rates);
  const raw = rawSurveyDays(input, merged);
  return raw > 0 ? money(raw / Math.max(1, safe(input.surveyorsOnSite))) : 0;
}

export function calculateSurveySiteDays(input: SurveyInput, rates?: Partial<SurveyAdminRates>) {
  const requirement = calculateSurveyDayRequirement(input, rates);
  return requirement > 0 ? Math.ceil(requirement) : 0;
}

export function calculateSurveyDistance(input: SurveyInput, roundTrips = 1) {
  const roundTripDistance = officeJourneyDistance(input.officeCount, input.primaryOfficeDistanceOneWay, input.secondaryOfficeDistanceOneWay);
  return money(roundTripDistance * safe(input.numberOfCars) * safe(roundTrips));
}

function budgetLine(section: Section, item: string, rate: number, unit: string, quantity: number, plCategory: PLCategory, costKind: Line["costKind"] = "operating"): Line {
  const cost = money(safe(rate) * safe(quantity));
  return { section, item, rate: safe(rate), unit, quantity: safe(quantity), cost, margin: 0, total: cost, discount: 0, originalTotal: cost, source: "Survey costing engine", plCategory, costKind };
}

function proposalLine(section: Section, item: string, budgetRate: number, unit: string, quantity: number, markup: number, plCategory: PLCategory, sellRate?: number, costKind: Line["costKind"] = "operating"): Line {
  const cost = money(safe(budgetRate) * safe(quantity));
  const total = money((sellRate === undefined ? safe(budgetRate) * (1 + safe(markup)) : safe(sellRate)) * safe(quantity));
  return { section, item, rate: safe(budgetRate), unit, quantity: safe(quantity), cost, margin: money(total - cost), total, discount: 0, originalTotal: total, source: "Survey costing engine", plCategory, costKind };
}

export function calculateSurveyProject(input: SurveyInput, savedRates?: Partial<SurveyAdminRates>): SurveyCalculationResult {
  const companyExchange = Number(input.exchangeRateToCompanyCurrency) > 0 ? Number(input.exchangeRateToCompanyCurrency) : 1;
  const groupExchange = Number(input.exchangeRateToGroupCurrency) > 0 ? Number(input.exchangeRateToGroupCurrency) : 1;
  const rates = surveyRatesInQuoteCurrency(savedRates, companyExchange);
  const subcontracted = input.surveyorSupply === "Subcontracted";
  const pmRequired = Boolean(input.projectManagerRequired);
  const travelPackageRequired = !subcontracted || pmRequired;
  const surveyors = safe(input.surveyorsOnSite);
  const labourers = input.labourerRequired ? safe(input.numberOfLabourers) : 0;
  const calculatedDayRequirement = calculateSurveyDayRequirement(input, rates);
  const calculatedSiteDays = calculateSurveySiteDays(input, rates);
  const hasSiteDaysOverride = input.siteDaysOverride !== null && Number.isFinite(Number(input.siteDaysOverride));
  const days = hasSiteDaysOverride ? Math.max(0, Math.round(Number(input.siteDaysOverride))) : calculatedSiteDays;
  const surveyorDays = subcontracted ? 0 : days * surveyors;
  const pmDays = pmRequired ? days : 0;
  const labourerDays = subcontracted ? 0 : days * labourers;
  const travelPattern = input.travelPattern ?? "legacy";
  const calculatedRoundTrips = days <= 0 ? 0 : travelPattern === "return_home"
    ? Math.ceil(days / Math.max(1, safe(input.siteDaysPerTrip)))
    : 1;
  const roundTrips = days <= 0 ? 0 : travelPattern === "custom"
    ? Math.max(1, Math.round(input.roundTripsOverride ?? calculatedRoundTrips))
    : calculatedRoundTrips;
  const travelDaysPerRoundTrip = input.travelMode === "Drive" ? Math.ceil(safe(input.driveTimeOneWayDays)) * 2 : 2;
  const travelDaysPerPerson = travelDaysPerRoundTrip * roundTrips;
  const surveyorTravelDays = subcontracted ? 0 : travelDaysPerPerson * surveyors;
  const pmTravelDays = pmRequired ? travelDaysPerPerson : 0;
  const labourerTravelDays = subcontracted ? 0 : travelDaysPerPerson * labourers;
  const continuousStay = travelPattern === "legacy" || travelPattern === "stay_on_site";
  const calculatedHotelNightsPerPerson = days <= 0 ? 0 : continuousStay
    ? days + 1 + safe(input.weekendDaysNotWorked)
    : days + roundTrips;
  const hotelNightsPerPerson = input.hotelNightsPerPersonOverride == null
    ? calculatedHotelNightsPerPerson
    : safe(input.hotelNightsPerPersonOverride);
  const calculatedSubsistenceDaysPerPerson = calculatedHotelNightsPerPerson;
  const subsistenceDaysPerPerson = input.subsistenceDaysPerPersonOverride == null
    ? calculatedSubsistenceDaysPerPerson
    : safe(input.subsistenceDaysPerPersonOverride);
  const surveyorHotelNights = !subcontracted && input.hotelRequired ? hotelNightsPerPerson * surveyors : 0;
  const pmHotelNights = pmRequired && input.hotelRequired ? hotelNightsPerPerson : 0;
  const labourerHotelNights = !subcontracted && input.hotelRequired ? hotelNightsPerPerson * labourers : 0;
  const hotelNights = Math.ceil(surveyorHotelNights + pmHotelNights + labourerHotelNights);
  const surveyorSubsistenceDays = !subcontracted && input.hotelRequired ? subsistenceDaysPerPerson * surveyors : 0;
  const pmSubsistenceDays = pmRequired && input.hotelRequired ? subsistenceDaysPerPerson : 0;
  const labourerSubsistenceDays = !subcontracted && input.hotelRequired ? subsistenceDaysPerPerson * labourers : 0;
  const distance = travelPackageRequired && input.travelMode === "Drive" ? calculateSurveyDistance(input, roundTrips) : 0;
  const flights = travelPackageRequired && input.travelMode === "Fly"
    ? ((subcontracted ? 0 : surveyors + labourers) + (pmRequired ? 1 : 0)) * roundTrips + safe(input.additionalFlights)
    : 0;
  const airportDays = travelPackageRequired && input.travelMode === "Fly" && input.airportTransport === "Drive" ? days + (continuousStay ? safe(input.weekendDaysNotWorked) : 0) + 2 * roundTrips : 0;
  const airportReturns = travelPackageRequired && input.travelMode === "Fly" && input.airportTransport === "Uber" ? roundTrips : 0;
  const carProductiveDays = travelPackageRequired && input.travelMode === "Drive" ? days * safe(input.numberOfCars) : 0;
  const carMobilisationDays = travelPackageRequired && input.travelMode === "Drive" && input.hotelRequired ? (travelDaysPerPerson + (continuousStay ? safe(input.weekendDaysNotWorked) : 0)) * safe(input.numberOfCars) : 0;
  const rentalProductiveDays = travelPackageRequired && input.travelMode === "Fly" ? days * safe(input.numberOfCars) : 0;
  const rentalMobilisationDays = travelPackageRequired && input.travelMode === "Fly" ? ((continuousStay ? safe(input.weekendDaysNotWorked) : 0) + 2 * roundTrips) * safe(input.numberOfCars) : 0;
  const weekendSurveyorDays = subcontracted ? 0 : safe(input.weekendDaysWorked) * surveyors;
  const selectedEquipment = input.selectedEquipment
    .map((selection) => ({ selection, equipment: rates.equipmentCatalog.find((item) => item.id === selection.equipmentId) }))
    .filter((row): row is { selection: SurveyInput["selectedEquipment"][number]; equipment: SurveyAdminRates["equipmentCatalog"][number] } => Boolean(row.equipment));
  const equipmentSiteDays = (selection: SurveyInput["selectedEquipment"][number]) => selection.siteDaysOverride == null ? days : safe(selection.siteDaysOverride);
  const selectedTests = input.selectedTests
    .map((selection) => ({ selection, test: rates.testCatalog.find((item) => item.id === selection.testId) }))
    .filter((row): row is { selection: SurveyInput["selectedTests"][number]; test: SurveyAdminRates["testCatalog"][number] } => Boolean(row.test));
  const pooledEquipmentUsage = new Map<string, { quantity: number; days: number }>();
  selectedEquipment.forEach(({ selection, equipment }) => {
    pooledEquipmentUsage.set(equipment.id, {
      quantity: safe(selection.quantity),
      days: equipment.chargingBasis === "site_day" ? equipmentSiteDays(selection) : 1
    });
  });
  selectedTests.filter(({ selection, test }) => selection.pricingModel === "activity" && test.equipmentId).forEach(({ selection, test }) => {
    const equipmentId = test.equipmentId!;
    const existing = pooledEquipmentUsage.get(equipmentId);
    pooledEquipmentUsage.set(equipmentId, {
      quantity: Math.max(1, existing?.quantity ?? 0),
      days: Math.max(safe(selection.equipmentDays ?? 0), existing?.days ?? 0)
    });
  });
  const pooledEquipment = [...pooledEquipmentUsage.entries()]
    .map(([equipmentId, usage]) => ({ equipment: rates.equipmentCatalog.find((item) => item.id === equipmentId), usage }))
    .filter((row): row is { equipment: SurveyAdminRates["equipmentCatalog"][number]; usage: { quantity: number; days: number } } => Boolean(row.equipment));
  const selectedEquipmentQuantity = pooledEquipment.reduce((sum, row) => sum + safe(row.usage.quantity), 0);
  const legacyEquipmentQuantity = selectedEquipment.length ? 0 : safe(input.numberOfProfs);
  const shippingEquipmentQuantity = selectedEquipmentQuantity || legacyEquipmentQuantity;
  const shippingQty = input.equipmentShippingRequired || (travelPackageRequired && input.travelMode === "Fly") ? 2 * shippingEquipmentQuantity : 0;
  const legacyEquipmentDays = days * legacyEquipmentQuantity;
  const equipmentBudgetPerDay = (pooledEquipment.filter((row) => row.equipment.chargingBasis === "site_day").reduce((sum, row) => sum + row.equipment.budgetRate * safe(row.usage.quantity) * safe(row.usage.days), 0)
    + rates.equipmentRentalBudgetDayRate * legacyEquipmentQuantity * days) / Math.max(1, days);
  const equipmentProposalPerDay = (pooledEquipment.filter((row) => row.equipment.chargingBasis === "site_day").reduce((sum, row) => sum + row.equipment.budgetRate * (1 + row.equipment.markup) * safe(row.usage.quantity) * safe(row.usage.days), 0)
    + rates.equipmentRentalBudgetDayRate * (1 + rates.equipmentRentalMarkup) * legacyEquipmentQuantity * days) / Math.max(1, days);
  const surveyorMarkup = input.potentialRemedials ? rates.surveyorRemedialsMarkup : rates.surveyorMarkup;
  const dayRateProject = input.pricingBasis === "day_rate";
  const subcontractQuantity = subcontracted ? (dayRateProject ? days : input.subcontractSurveyCost > 0 ? 1 : 0) : 0;
  const expectedStandDownDays = dayRateProject ? safe(input.expectedStandDownDays) : 0;
  const standbyPeople = subcontracted ? 0 : surveyors + labourers;
  const standbyTransportQuantity = subcontracted ? 0 : safe(input.numberOfCars);
  const standbyProposalLines: Line[] = [];
  let standbyBudgetPerDay = 0;
  let standbyProposalPerDay = 0;
  const addStandby = (section: Section, item: string, budgetRate: number, quantityPerDay: number, markup: number, plCategory: PLCategory) => {
    if (budgetRate <= 0 || quantityPerDay <= 0) return;
    standbyBudgetPerDay += budgetRate * quantityPerDay;
    standbyProposalPerDay += budgetRate * quantityPerDay * (1 + Math.max(0, markup));
    if (expectedStandDownDays > 0) standbyProposalLines.push(proposalLine(section, item, budgetRate, "stand-down day", quantityPerDay * expectedStandDownDays, markup, plCategory, undefined, "stand_down"));
  };
  if (subcontracted) addStandby("Subcontract", "Subcontracted Survey Stand-down", input.subcontractStandbyCost, 1, input.subcontractStandbyMarkup, "Subcontract");
  if (!subcontracted) {
    addStandby("Labour", "Surveyor Stand-down", rates.standbySurveyorBudgetDayRate, surveyors, rates.standbySurveyorMarkup, "Labour");
    addStandby("Labour", "Labourer Stand-down", rates.standbyLabourerBudgetDayRate, labourers, rates.standbyLabourerMarkup, "Labour");
    if (input.hotelRequired) {
      addStandby("Hotel", "Stand-down Hotel", rates.hotelBudgetNightRate, standbyPeople, rates.hotelMarkup, "Hotel/Subsistence");
      addStandby("Subsistence", "Stand-down Subsistence", rates.standbySubsistenceBudgetDayRate, standbyPeople, rates.standbySubsistenceMarkup, "Hotel/Subsistence");
    }
    if (input.travelMode === "Drive") addStandby("Travel", "Stand-down Company Car", rates.companyCarBudgetDayRate, standbyTransportQuantity, rates.companyCarMarkup, "Travel");
    if (input.travelMode === "Fly") addStandby("Travel", "Stand-down Rental Car", rates.carRentalBudgetDayRate, standbyTransportQuantity, rates.carRentalMarkup, "Travel");
  }

  const proposalLines: Line[] = [
    proposalLine("Labour", "Surveyor", rates.surveyorBudgetDayRate, "day", surveyorDays, surveyorMarkup, "Labour"),
    proposalLine("Labour", "Labourer", rates.labourerBudgetDayRate, "day", labourerDays, rates.labourerMarkup, "Labour"),
    proposalLine("Labour", "Project Manager", rates.projectManagerBudgetDayRate, "day", pmDays, rates.projectManagerMarkup, "Labour"),
    proposalLine("Labour", "Weekend Surveyor", rates.weekendBudgetDayRate, "day", weekendSurveyorDays, rates.weekendMarkup, "Labour"),
    proposalLine("Subcontract", dayRateProject ? "Subcontracted Survey Productive Day" : "Subcontracted Survey Package", safe(input.subcontractSurveyCost), dayRateProject ? "day" : "item", subcontractQuantity, safe(input.subcontractSurveyMarkup), "Subcontract"),
    proposalLine("Subcontract", "Subcontracted Survey Mobilisation", safe(input.subcontractMobilisationCost), "item", dayRateProject && subcontracted && input.subcontractMobilisationCost > 0 ? 1 : 0, safe(input.subcontractMobilisationMarkup), "Subcontract", undefined, "mobilisation"),
    proposalLine("Labour", "Surveyor Travel", rates.surveyorTravelBudgetDayRate, "day", surveyorTravelDays, rates.surveyorTravelMarkup, "Labour", undefined, "mobilisation"),
    proposalLine("Labour", "Labourer Travel", rates.labourerTravelBudgetDayRate, "day", labourerTravelDays, rates.labourerTravelMarkup, "Labour", undefined, "mobilisation"),
    proposalLine("Labour", "Project Manager Travel", rates.projectManagerTravelBudgetDayRate, "day", pmTravelDays, rates.projectManagerTravelMarkup, "Labour", undefined, "mobilisation"),
    proposalLine("Travel", input.distanceUnit === "miles" ? "Mileage" : "Kilometres", rates.distanceBudgetRate, distanceRateUnit(input.distanceUnit), distance, rates.distanceMarkup, "Travel", undefined, "mobilisation"),
    proposalLine("Travel", "Return Flight", rates.returnFlightBudgetRate, "flight", flights, rates.returnFlightMarkup, "Travel", undefined, "mobilisation"),
    proposalLine("Travel", "Return Airport Transfer", rates.airportUberBudgetRate, "return", airportReturns, rates.airportTransportMarkup, "Travel", undefined, "mobilisation"),
    proposalLine("Travel", "Airport Parking", rates.airportParkingBudgetDayRate, "day", airportDays, rates.airportTransportMarkup, "Travel", undefined, "mobilisation"),
    proposalLine("Hotel", "Surveyor Hotel", rates.hotelBudgetNightRate, "night", surveyorHotelNights, rates.hotelMarkup, "Hotel/Subsistence"),
    proposalLine("Hotel", "Project Manager Hotel", rates.hotelBudgetNightRate, "night", pmHotelNights, rates.hotelMarkup, "Hotel/Subsistence"),
    proposalLine("Hotel", "Labourer Hotel", rates.hotelBudgetNightRate, "night", labourerHotelNights, rates.hotelMarkup, "Hotel/Subsistence"),
    proposalLine("Haulage", "Equipment Shipping", rates.equipmentShippingBudgetRate, "one way", shippingQty, rates.equipmentShippingMarkup, "Haulage", undefined, "mobilisation"),
    proposalLine("Travel", "Company Car", rates.companyCarBudgetDayRate, "day", carProductiveDays, rates.companyCarMarkup, "Travel"),
    proposalLine("Travel", "Company Car - Mobilisation", rates.companyCarBudgetDayRate, "day", carMobilisationDays, rates.companyCarMarkup, "Travel", undefined, "mobilisation"),
    proposalLine("Travel", "Car Rental", rates.carRentalBudgetDayRate, "day", rentalProductiveDays, rates.carRentalMarkup, "Travel"),
    proposalLine("Travel", "Car Rental - Mobilisation", rates.carRentalBudgetDayRate, "day", rentalMobilisationDays, rates.carRentalMarkup, "Travel", undefined, "mobilisation"),
    ...pooledEquipment.map(({ usage, equipment }) => proposalLine("Equipment", equipment.name, equipment.budgetRate, equipment.chargingBasis === "site_day" ? "equipment day" : "deployment", safe(usage.quantity) * (equipment.chargingBasis === "site_day" ? safe(usage.days) : 1), equipment.markup, "Equipment")),
    proposalLine("Equipment", "Equipment Rental", rates.equipmentRentalBudgetDayRate, "prof day", legacyEquipmentDays, rates.equipmentRentalMarkup, "Equipment"),
    proposalLine("Subsistence", "Surveyor Subsistence", rates.subsistenceBudgetDayRate, "day", surveyorSubsistenceDays, rates.subsistenceMarkup, "Hotel/Subsistence"),
    proposalLine("Subsistence", "Project Manager Subsistence", rates.subsistenceBudgetDayRate, "day", pmSubsistenceDays, rates.subsistenceMarkup, "Hotel/Subsistence"),
    proposalLine("Subsistence", "Labourer Subsistence", rates.subsistenceBudgetDayRate, "day", labourerSubsistenceDays, rates.subsistenceMarkup, "Hotel/Subsistence"),
    proposalLine("Reports", "Engineering Report", rates.engineeringReportBudgetRate, "item", input.surveyReport ? 1 : 0, rates.engineeringReportMarkup, "Labour"),
    proposalLine("Reports", "Error Plan", rates.errorPlanBudgetRate, "item", input.errorPlan ? 1 : 0, rates.errorPlanMarkup, "Labour"),
    ...selectedTests.map(({ selection, test }) => selection.pricingModel === "activity"
      ? proposalLine("Reports", `Test analysis & report - ${test.name}`, test.reportBudgetRate, "report", 1, test.reportMarkup, "Labour")
      : proposalLine(
        test.delivery === "subcontract" ? "Subcontract" : "Reports",
        `Test - ${test.name}`,
        test.budgetRate,
        test.chargingBasis === "fixed" ? "item" : test.chargingBasis,
        test.chargingBasis === "fixed" ? 1 : safe(selection.quantity),
        test.markup,
        test.delivery === "subcontract" ? "Subcontract" : test.plCategory
      )),
    ...input.additionalItems.map((item) => proposalLine("Additional items", item.name, item.rate, item.unit, item.quantity, item.markup, item.plCategory)),
    ...standbyProposalLines
  ];

  const productiveBudgetRate = subcontracted
    ? money(safe(input.subcontractSurveyCost) / (dayRateProject ? 1 : Math.max(1, days)) + equipmentBudgetPerDay)
    : money(
      rates.surveyorBudgetDayRate * surveyors
      + rates.labourerBudgetDayRate * labourers
      + (days ? rates.weekendBudgetDayRate * weekendSurveyorDays / days : 0)
      + (input.hotelRequired ? rates.hotelBudgetNightRate * standbyPeople : 0)
      + (input.hotelRequired ? rates.subsistenceBudgetDayRate * standbyPeople : 0)
      + equipmentBudgetPerDay
      + (input.travelMode === "Drive" ? rates.companyCarBudgetDayRate * safe(input.numberOfCars) : rates.carRentalBudgetDayRate * safe(input.numberOfCars))
    );
  const calculatedProductiveProposalRate = subcontracted
    ? money(safe(input.subcontractSurveyCost) * (1 + safe(input.subcontractSurveyMarkup)) / (dayRateProject ? 1 : Math.max(1, days)) + equipmentProposalPerDay)
    : money(
      rates.surveyorBudgetDayRate * (1 + surveyorMarkup) * surveyors
      + rates.labourerBudgetDayRate * (1 + rates.labourerMarkup) * labourers
      + (days ? rates.weekendBudgetDayRate * (1 + rates.weekendMarkup) * weekendSurveyorDays / days : 0)
      + (input.hotelRequired ? rates.hotelBudgetNightRate * (1 + rates.hotelMarkup) * standbyPeople : 0)
      + (input.hotelRequired ? rates.subsistenceBudgetDayRate * (1 + rates.subsistenceMarkup) * standbyPeople : 0)
      + equipmentProposalPerDay
      + (input.travelMode === "Drive" ? rates.companyCarBudgetDayRate * (1 + rates.companyCarMarkup) * safe(input.numberOfCars) : rates.carRentalBudgetDayRate * (1 + rates.carRentalMarkup) * safe(input.numberOfCars))
    );
  const calculatedStandbyBudgetRate = money(standbyBudgetPerDay);
  const calculatedStandbyProposalRate = money(standbyProposalPerDay);
  const discountFactor = 1 - Math.min(100, safe(input.discountPercentage)) / 100;
  const productiveProposalRate = dayRateProject && input.productiveRateOverride !== null ? input.productiveRateOverride : money(calculatedProductiveProposalRate * discountFactor);
  const standbyProposalRate = dayRateProject && input.standbyRateOverride !== null ? input.standbyRateOverride : money(calculatedStandbyProposalRate * discountFactor);
  const productiveTargetBeforeDiscount = discountFactor > 0 ? productiveProposalRate / discountFactor : productiveProposalRate;
  const standbyTargetBeforeDiscount = discountFactor > 0 ? standbyProposalRate / discountFactor : standbyProposalRate;
  if (dayRateProject && days && input.productiveRateOverride !== null) proposalLines.push(proposalLine("Labour", "Productive day rate adjustment", 0, "adjustment", 1, 0, "Labour", money((productiveTargetBeforeDiscount - calculatedProductiveProposalRate) * days)));
  if (dayRateProject && expectedStandDownDays && input.standbyRateOverride !== null) proposalLines.push(proposalLine("Labour", "Stand-down day rate adjustment", 0, "adjustment", 1, 0, "Labour", money((standbyTargetBeforeDiscount - calculatedStandbyProposalRate) * expectedStandDownDays)));

  const budgetLines = proposalLines.map((item) => budgetLine(item.section, item.item, item.rate, item.unit, item.quantity, item.plCategory, item.costKind));
  const originalProposalTotal = money(proposalLines.reduce((sum, item) => sum + item.total, 0));
  const discountPercentage = Math.min(100, safe(input.discountPercentage));
  const discountAmount = money(originalProposalTotal * discountPercentage / 100);
  const discountedLines = proposalLines.map((item) => {
    const discount = originalProposalTotal ? money(discountAmount * item.originalTotal / originalProposalTotal) : 0;
    return { ...item, discount, total: money(item.originalTotal - discount) };
  });
  const proposalTotal = money(discountedLines.reduce((sum, item) => sum + item.total, 0));
  const budgetCost = money(budgetLines.reduce((sum, item) => sum + item.total, 0));
  const budgetProfit = money(proposalTotal - budgetCost);
  const budgetMargin = proposalTotal ? money(budgetProfit / proposalTotal * 100) : 0;
  const budgetMarkup = budgetCost ? money(budgetProfit / budgetCost * 100) : 0;
  const dailyRate = money(productiveProposalRate);
  const mobilisationRate = money(discountedLines.filter((item) => item.costKind === "mobilisation").reduce((sum, item) => sum + item.total, 0));
  const mobilisationBudget = money(budgetLines.filter((item) => item.costKind === "mobilisation").reduce((sum, item) => sum + item.total, 0));
  const standbyRate = money(standbyProposalRate);
  const details = {
    surveyType: input.surveyType,
    calculatedDayRequirement,
    calculatedSiteDays,
    siteDaysOverridden: hasSiteDaysOverride && days !== calculatedSiteDays,
    totalDaysOnSite: days,
    hotelNights,
    chargeableDistance: distance,
    distanceUnit: input.distanceUnit,
    surveyorDays,
    projectManagerDays: pmDays,
    labourerDays,
    surveyorTravelDays,
    projectManagerTravelDays: pmTravelDays,
    labourerTravelDays,
    travelPattern,
    roundTrips,
    travelDaysPerPerson,
    calculatedHotelNightsPerPerson,
    hotelNightsPerPerson,
    hotelNightsPerPersonOverridden: input.hotelNightsPerPersonOverride !== null && hotelNightsPerPerson !== calculatedHotelNightsPerPerson,
    calculatedSubsistenceDaysPerPerson,
    subsistenceDaysPerPerson,
    subsistenceDaysPerPersonOverridden: input.subsistenceDaysPerPersonOverride !== null && subsistenceDaysPerPerson !== calculatedSubsistenceDaysPerPerson
  };

  const result: ProjectCalculations = {
    costingModule: "survey", projectReference: input.projectReference, client: input.client, location: input.location,
    serviceSummary: `Survey - ${input.surveyType}`, grindingDays: 0, screedDays: 0, repairDays: 0, siteDays: days,
    phaseRows: [], proposalLines: discountedLines, budgetLines, repairMaterialCalcs: [], originalProposalTotal,
    discountAmount, proposalTotal, budgetCost, budgetProfit, budgetMargin, budgetMarkup, bdmBonusBudget: 0, bdmBonusRate: 0,
    proposalCompanyCurrency: money(proposalTotal * companyExchange), budgetCompanyCurrency: money(budgetCost * companyExchange), proposalGroupCurrency: money(proposalTotal * groupExchange),
    budgetGroupCurrency: money(budgetCost * groupExchange), dailyRate, mobilisationRate, mobilisationBudget, travelTotal: money(discountedLines.filter((item) => item.plCategory === "Travel").reduce((sum, item) => sum + item.total, 0)),
    haulageTotal: money(discountedLines.filter((item) => item.plCategory === "Haulage").reduce((sum, item) => sum + item.total, 0)), standbyRate,
    rateSchedules: [{ workPackageName: `Survey - ${input.surveyType}`, service: "Survey", pricingBasis: input.pricingBasis, estimatedDays: days, productiveBudgetRate, productiveProposalRate: dailyRate, productiveRateOverridden: dayRateProject && input.productiveRateOverride !== null, mobilisationBudget, mobilisationProposal: mobilisationRate, standbyBudgetRate: calculatedStandbyBudgetRate, standbyProposalRate: standbyRate, standbyRateOverridden: dayRateProject && input.standbyRateOverride !== null, expectedStandDownDays, overrideReason: dayRateProject ? input.rateOverrideReason : "" }],
    survey: details
  };
  return result as SurveyCalculationResult;
}
