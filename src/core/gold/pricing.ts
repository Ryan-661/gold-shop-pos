import type { ExactRational, RecordId } from "../common";
import type { MmkDecimal } from "../money/money";
import type { GoldRateSnapshot } from "./rate";

export interface PricingPolicyReference {
  readonly id: RecordId;
  readonly version: string;
}

/** Inputs and output are captured only when a confirmed calculator exists. */
export interface ValuationSnapshot {
  readonly policy: PricingPolicyReference;
  readonly rate: GoldRateSnapshot;
  readonly exactInputs: Readonly<Record<string, ExactRational | string>>;
  readonly outputMmk: MmkDecimal;
}
