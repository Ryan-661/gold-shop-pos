// Preserve the accepted preview API while sharing its pure manual-input rules.
export {
  manualWeightInputPolicy as previewWeightInputPolicy,
  normalizeWeightDigits as normalizePreviewDigits,
  manualWeightDecimal,
} from "../core/gold/manualWeightInput";
