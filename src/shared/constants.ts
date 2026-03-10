// Standard 4px spacing scale used for design grid checks
export const SPACING_SCALE = [0, 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96];

// Maximum font style combinations before warning
export const MAX_TYPOGRAPHY_STYLES = 6;

// Minimum touch target size (px) per WCAG / Apple HIG
export const MIN_TOUCH_TARGET = 44;

// WCAG contrast ratio thresholds
export const WCAG_AA_NORMAL = 4.5;
export const WCAG_AA_LARGE = 3.0;
export const WCAG_AAA_NORMAL = 7.0;

// Large text threshold: 18px regular or 14px bold
export const LARGE_TEXT_SIZE = 18;
export const LARGE_TEXT_BOLD_SIZE = 14;
export const BOLD_WEIGHT_THRESHOLD = 700;

// Scene graph extraction limits
export const MAX_TREE_DEPTH = 15;
export const MAX_SIBLINGS_FULL = 20;
export const MAX_SIBLINGS_SUMMARY = 10;

// Alignment tolerance: elements within this distance (px) are "nearly aligned"
export const ALIGNMENT_TOLERANCE = 3;

// Screenshot export settings
export const SCREENSHOT_FORMAT = 'PNG' as const;
export const SCREENSHOT_MAX_WIDTH = 1200;

// Annotation layer name
export const ANNOTATION_FRAME_NAME = '🔍 AI Design Review';
export const ANNOTATION_PLUGIN_DATA_KEY = 'ai-design-review-annotation';

// Backend API URL.
// In the UI build, Vite's `define` config replaces `__API_BASE_URL__` at build time.
// In the backend (or tests), it falls back to the production URL.
declare const __API_BASE_URL__: string | undefined;
export const API_BASE_URL: string =
  typeof __API_BASE_URL__ !== 'undefined' ? __API_BASE_URL__ : 'https://api.aidesignreviewer.com';
