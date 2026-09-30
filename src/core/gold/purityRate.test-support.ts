import { exactDecimal } from "../common";
import { createConfirmedPurityCatalog } from "./purityCatalog";
import { capturePurityGradeSnapshot } from "./purity";
import { createBaseGoldRate, captureGoldRateRecordSnapshot } from "./rateBook";
import {
  capturePurposeRateSnapshot,
  type GoldRatePurpose,
} from "./purposeRate";
import { MY_GOLD_WEIGHT_STANDARD } from "./weightStandard";

export const fixtureTime = "2026-09-29T08:00:00Z";
export const fixtureActor = {
  actorId: "staff-1",
  branchId: "branch-1",
  deviceId: "device-1",
  occurredAtUtc: fixtureTime,
  businessDate: "2026-09-29",
  timeZone: "Asia/Yangon",
};

export function fixtureGrade(id = "16-pae") {
  const grade = createConfirmedPurityCatalog(fixtureTime).find(
    (value) => value.id === id,
  );
  if (!grade) throw new Error("missing_test_grade");
  return capturePurityGradeSnapshot(grade, fixtureTime);
}

/** Fictional test rates only; no application default rate exists. */
export function fixtureBaseRate() {
  return createBaseGoldRate({
    id: "base-1",
    version: "1",
    purity: fixtureGrade(),
    buyRateMmk: exactDecimal("7680000"),
    sellRateMmk: exactDecimal("8000000"),
    effectiveAtUtc: fixtureTime,
    createdAtUtc: fixtureTime,
    branchId: "branch-1",
    createdBy: "staff-1",
    source: "test-fixture",
  });
}

export function fixtureBaseSnapshot() {
  return captureGoldRateRecordSnapshot(fixtureBaseRate(), fixtureTime);
}

export function fixturePurposeRate<P extends GoldRatePurpose>(
  purpose: P,
  amount = "8000000",
) {
  return capturePurposeRateSnapshot(
    {
      id: `rate-${purpose}`,
      version: "1",
      rateType: purpose,
      purity: fixtureGrade(),
      weightStandard: MY_GOLD_WEIGHT_STANDARD,
      unit: "kyattha",
      mmkPerKyattha: exactDecimal(amount),
      effectiveAtUtc: fixtureTime,
      createdAtUtc: fixtureTime,
      branchId: "branch-1",
      source: "fictional-test-rate",
      createdBy: "staff-1",
    },
    fixtureTime,
  );
}

/** Independently written owner expectations, including fictional rate calculations. */
export const gradeExamples = [
  {
    id: "16-pae",
    pae: "16",
    yway: "0",
    numerator: "128",
    percentage: "100",
    karat: "24",
    sell: "8000000",
    buy: "7680000",
  },
  {
    id: "15-pae-2-yway",
    pae: "15",
    yway: "2",
    numerator: "122",
    percentage: "95.3125",
    karat: "22.875",
    sell: "7625000",
    buy: "7320000",
  },
  {
    id: "15-pae",
    pae: "15",
    yway: "0",
    numerator: "120",
    percentage: "93.75",
    karat: "22.5",
    sell: "7500000",
    buy: "7200000",
  },
  {
    id: "14-pae-2-yway",
    pae: "14",
    yway: "2",
    numerator: "114",
    percentage: "89.0625",
    karat: "21.375",
    sell: "7125000",
    buy: "6840000",
  },
  {
    id: "14-pae",
    pae: "14",
    yway: "0",
    numerator: "112",
    percentage: "87.5",
    karat: "21",
    sell: "7000000",
    buy: "6720000",
  },
  {
    id: "13-pae",
    pae: "13",
    yway: "0",
    numerator: "104",
    percentage: "81.25",
    karat: "19.5",
    sell: "6500000",
    buy: "6240000",
  },
  {
    id: "12-pae",
    pae: "12",
    yway: "0",
    numerator: "96",
    percentage: "75",
    karat: "18",
    sell: "6000000",
    buy: "5760000",
  },
];
