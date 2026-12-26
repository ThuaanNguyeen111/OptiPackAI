export * from './types';
export {
  expandToUnits,
  DEFAULT_FRAGILE_CUSHION_MM,
  type ExpandOptions,
  foldUnit,
  foldShapes,
  foldTimes,
  foldCount,
  MAX_FOLDS,
  cmToMmCeil,
  kgToGCeil,
  orientedDims,
} from './units';
export { validateCandidate } from './validator';
export { consolidateCartons } from './improve';
export { selectMaterials, DEFAULT_MATERIAL_RULES, BRAND_BOX_MATERIAL_RULES, withBrandBoxRules } from './material-selector';
export {
  DEFAULT_MAILER_FIT,
  filledMailerDims,
  flattest,
  mailerFits,
  stackOf,
  stackPlacements,
  type FlatUnit,
  type MailerFitOptions,
  type MailerStack,
} from './mailer-fit';
export {
  packOrder,
  packIntoBox,
  buildOk,
  sortBoxesByPreference,
  MAX_UNITS,
  DEFAULT_VOLUMETRIC_DIVISOR,
  isProvenInfeasible,
} from './greedy-packer';
export { lowerBoundCartons } from './lower-bound';
export {
  CheckBudget,
  DEFAULT_MAX_CHECKS,
  DEFAULT_MULTI_MAX_CHECKS,
} from './budget';
export {
  packIntoMultipleCartons,
  type MultiCartonOptions,
  type MultiCartonPlan,
} from './multi-carton-packer';
export {
  describePackingSteps,
  describePosition,
  describeOrientation,
  buildTemplateGuide,
  type GuideStepFacts,
  type GuideItemProfile,
  type GuideZipBag,
  type GuideMaterial,
  type GuideStepText,
  type GuideText,
  cutBoxNote,
} from './packing-guide';
