import type { CurrencyCode } from "../../company";
import type { DistanceUnit, Line, OfficeCount, PackagePricingBasis, PLCategory, ProjectCalculations } from "../../types";

export type SurveyType = "AutoStore" | "Fmin" | "Exotec" | "Robotics" | "Level Survey Only" | "Prof Runs Only" | "Bespoke";
export type SurveyorSupply = "In-house" | "Subcontracted";
export type SurveyTravelMode = "Drive" | "Fly";
export type SurveyAirportTransport = "N/A" | "Drive" | "Uber";
export type SurveyTravelPattern = "legacy" | "stay_on_site" | "return_home" | "custom";
export type SurveyEquipmentChargingBasis = "site_day" | "deployment";
export type SurveyTestChargingBasis = "each" | "hour" | "day" | "m2" | "fixed";
export type SurveyTestDelivery = "internal" | "subcontract";
export type SurveyTestVisitMode = "survey_visit" | "qa_visit" | "standalone_visit";

export type SurveyEquipmentCatalogItem = {
  id: string;
  name: string;
  purchaseCost: number;
  recoveryUnits: number;
  budgetRate: number;
  markup: number;
  chargingBasis: SurveyEquipmentChargingBasis;
  active: boolean;
  checklistNotes: string;
};

export type SurveyEquipmentSelection = {
  equipmentId: string;
  quantity: number;
  /** Null follows the whole calculated site programme. */
  siteDaysOverride?: number | null;
};

export type SurveyTestCatalogItem = {
  id: string;
  name: string;
  description: string;
  budgetRate: number;
  markup: number;
  chargingBasis: SurveyTestChargingBasis;
  delivery: SurveyTestDelivery;
  plCategory: PLCategory;
  active: boolean;
  checklistNotes: string;
  /** Equipment is pooled with the main survey equipment and charged once. */
  equipmentId: string | null;
  /** A fixed analysis and reporting charge per selected test activity. */
  reportBudgetRate: number;
  reportMarkup: number;
};

export type SurveyTestSelection = {
  testId: string;
  /** Retained solely to reproduce historical saved test pricing. */
  quantity: number;
  /** New activities use time, kit hire and one report instead of a per-test price. */
  pricingModel?: "legacy" | "activity";
  /** Operational equipment-use time for the selected test. */
  equipmentDays?: number;
  /** Extra whole or part days this test adds to the site programme. */
  additionalSiteDays?: number;
  visitMode: SurveyTestVisitMode;
};

export type SurveyAdditionalItem = {
  id?: string;
  name: string;
  rate: number;
  unit: string;
  quantity: number;
  markup: number;
  plCategory: PLCategory;
};

export type SurveyInput = {
  projectReference: string;
  client: string;
  location: string;
  revision: string;
  costedBy: string;
  quoteCurrency: CurrencyCode;
  exchangeRateToCompanyCurrency: number;
  exchangeRateToGroupCurrency: number;
  exchangeRateLockedAt?: string;
  distanceUnit: DistanceUnit;
  officeCount: OfficeCount;
  surveyType: SurveyType;
  autoStoreArea: number;
  fminRuns: number;
  exotecRuns: number;
  exotecArea: number;
  roboticsArea: number;
  levelSurveyArea: number;
  profRunsOnly: number;
  surveyorSupply: SurveyorSupply;
  subcontractSurveyCost: number;
  subcontractSurveyMarkup: number;
  subcontractMobilisationCost: number;
  subcontractMobilisationMarkup: number;
  subcontractStandbyCost: number;
  subcontractStandbyMarkup: number;
  pricingBasis: PackagePricingBasis;
  expectedStandDownDays: number;
  productiveRateOverride: number | null;
  standbyRateOverride: number | null;
  rateOverrideReason: string;
  projectManagerRequired: boolean;
  surveyorsOnSite: number;
  additionalDays: number;
  siteDaysOverride: number | null;
  labourerRequired: boolean;
  numberOfLabourers: number;
  hotelRequired: boolean;
  weekendDaysWorked: number;
  weekendDaysNotWorked: number;
  /** Legacy projects retain their original one-round-trip calculation. */
  travelPattern: SurveyTravelPattern;
  siteDaysPerTrip: number;
  roundTripsOverride: number | null;
  hotelNightsPerPersonOverride: number | null;
  subsistenceDaysPerPersonOverride: number | null;
  /** Retained so historical survey projects keep their original calculation. */
  numberOfProfs: number;
  selectedEquipment: SurveyEquipmentSelection[];
  selectedTests: SurveyTestSelection[];
  primaryOfficeDistanceOneWay: number;
  secondaryOfficeDistanceOneWay: number;
  driveTimeOneWayDays: number;
  travelMode: SurveyTravelMode;
  numberOfCars: number;
  numberOfCarsOverridden: boolean;
  airportTransport: SurveyAirportTransport;
  surveyReport: boolean;
  errorPlan: boolean;
  potentialRemedials: boolean;
  equipmentShippingRequired: boolean;
  additionalFlights: number;
  additionalItems: SurveyAdditionalItem[];
  discountPercentage: number;
  markupOverrideReason: string;
};

export type SurveyAdminRates = {
  surveyorBudgetDayRate: number;
  surveyorMarkup: number;
  surveyorRemedialsMarkup: number;
  surveyorTravelBudgetDayRate: number;
  surveyorTravelMarkup: number;
  labourerBudgetDayRate: number;
  labourerMarkup: number;
  labourerTravelBudgetDayRate: number;
  labourerTravelMarkup: number;
  projectManagerBudgetDayRate: number;
  projectManagerMarkup: number;
  projectManagerTravelBudgetDayRate: number;
  projectManagerTravelMarkup: number;
  weekendBudgetDayRate: number;
  weekendMarkup: number;
  distanceBudgetRate: number;
  distanceMarkup: number;
  returnFlightBudgetRate: number;
  returnFlightMarkup: number;
  airportUberBudgetRate: number;
  airportParkingBudgetDayRate: number;
  airportTransportMarkup: number;
  hotelBudgetNightRate: number;
  hotelMarkup: number;
  equipmentShippingBudgetRate: number;
  equipmentShippingMarkup: number;
  companyCarBudgetDayRate: number;
  companyCarMarkup: number;
  carRentalBudgetDayRate: number;
  carRentalMarkup: number;
  equipmentRentalBudgetDayRate: number;
  equipmentRentalMarkup: number;
  subsistenceBudgetDayRate: number;
  subsistenceMarkup: number;
  engineeringReportBudgetRate: number;
  engineeringReportMarkup: number;
  errorPlanBudgetRate: number;
  errorPlanMarkup: number;
  qaAssistedAnalysisReportBudgetRate: number;
  qaAssistedAnalysisReportMarkup: number;
  defaultSubcontractMarkup: number;
  standbySurveyorBudgetDayRate: number;
  standbySurveyorMarkup: number;
  standbyLabourerBudgetDayRate: number;
  standbyLabourerMarkup: number;
  standbySubsistenceBudgetDayRate: number;
  standbySubsistenceMarkup: number;
  dailyOutputAutoStoreArea: number;
  dailyOutputFminRuns: number;
  dailyOutputExotecRuns: number;
  dailyOutputExotecArea: number;
  dailyOutputRoboticsArea: number;
  dailyOutputLevelSurveyArea: number;
  dailyOutputProfRunsOnly: number;
  equipmentCatalog: SurveyEquipmentCatalogItem[];
  testCatalog: SurveyTestCatalogItem[];
};

export type SurveyCalculationDetails = {
  surveyType: SurveyType;
  calculatedDayRequirement: number;
  calculatedSiteDays: number;
  siteDaysOverridden: boolean;
  totalDaysOnSite: number;
  hotelNights: number;
  chargeableDistance: number;
  distanceUnit: DistanceUnit;
  surveyorDays: number;
  projectManagerDays: number;
  labourerDays: number;
  surveyorTravelDays: number;
  projectManagerTravelDays: number;
  labourerTravelDays: number;
  travelPattern: SurveyTravelPattern;
  roundTrips: number;
  travelDaysPerPerson: number;
  calculatedHotelNightsPerPerson: number;
  hotelNightsPerPerson: number;
  hotelNightsPerPersonOverridden: boolean;
  calculatedSubsistenceDaysPerPerson: number;
  subsistenceDaysPerPerson: number;
  subsistenceDaysPerPersonOverridden: boolean;
};

export type SurveyCalculationResult = ProjectCalculations & {
  costingModule: "survey";
  survey: SurveyCalculationDetails;
  proposalLines: Line[];
  budgetLines: Line[];
};
