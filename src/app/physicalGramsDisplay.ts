import type { PhysicalNetGoldWeight } from "../core/gold/jewelryWeight";
import { physicalInventoryYway } from "../core/gold/jewelryWeight";
import { convertWeightValue } from "../core/gold/weightConversion";
import { formatMmk } from "../core/money/money";
import { formatExactPreviewValue } from "./jewelryPreviewModel";

/** Display-only nearest 0.001 g, ties up. Neither the input nor its snapshot is changed. */
export function physicalGramsDisplay(weight: PhysicalNetGoldWeight): {
  readonly compact: string;
  readonly exact: string;
} {
  const grams = convertWeightValue(
    physicalInventoryYway(weight),
    "yway",
    "gram",
    weight.weightStandard,
  );
  const numerator = BigInt(grams.numerator) * 1000n;
  const denominator = BigInt(grams.denominator);
  const rounded =
    numerator / denominator +
    ((numerator % denominator) * 2n >= denominator ? 1n : 0n);
  return Object.freeze({
    compact: `${formatMmk(rounded / 1000n)}.${(rounded % 1000n).toString().padStart(3, "0")}`,
    exact: formatExactPreviewValue(grams),
  });
}
