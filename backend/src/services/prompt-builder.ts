import type { IssueCategory, Issue } from '../../../src/shared/types/issues';
import type {
  SceneGraphData,
  SGNode,
  ColorEntry,
  TypographyEntry,
  ComponentEntry,
} from '../../../src/shared/types/analysis';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_DEPTH = 10;
const MAX_SIBLINGS = 20;
const KEEP_FIRST = 10;
const KEEP_LAST = 5;
const TARGET_CHARS = 30_000;

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Supported feedback languages
// ---------------------------------------------------------------------------

export const SUPPORTED_LANGUAGES = ['en', 'ru', 'es', 'de', 'fr', 'pt', 'ja', 'ko', 'zh'] as const;

export type FeedbackLanguage = (typeof SUPPORTED_LANGUAGES)[number];

// ---------------------------------------------------------------------------
// Industry-specific prompt customization
// ---------------------------------------------------------------------------

export const SUPPORTED_INDUSTRIES = [
  'general',
  'saas',
  'ecommerce',
  'mobile',
  'fintech',
  'healthcare',
] as const;

export type IndustryType = (typeof SUPPORTED_INDUSTRIES)[number];

const LANGUAGE_NAMES: Record<FeedbackLanguage, string> = {
  en: 'English',
  ru: 'Russian',
  es: 'Spanish',
  de: 'German',
  fr: 'French',
  pt: 'Portuguese',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
};

const INDUSTRY_CONTEXT: Record<IndustryType, string> = {
  general: '',
  saas: `INDUSTRY CONTEXT: SaaS B2B Application
===================
- Prioritize information density and scannability — SaaS users are task-oriented power users.
- Navigation patterns must support deep hierarchies (sidebar + breadcrumbs + tabs).
- Data tables, filters, and bulk actions should follow established patterns (Notion, Linear, Figma).
- Empty states and onboarding flows are critical for activation — flag missing empty states as WARNING.
- Settings/config screens need clear grouping and progressive disclosure.
- Status indicators, badges, and color-coded states should be consistent.
- CTAs like "Upgrade" or "Add" must be prominent without disrupting workflow.`,

  ecommerce: `INDUSTRY CONTEXT: E-commerce / Retail
===================
- Product imagery must be prominent — hero images, galleries, and thumbnails need visual priority.
- Trust signals (reviews, ratings, badges, secure checkout) should be visible and accessible.
- CTAs ("Add to Cart", "Buy Now") must have WCAG AA contrast and be above the fold on mobile.
- Price display: ensure clear hierarchy between original price, discount, and final price.
- Cart/checkout flow must minimize friction — progress indicators, inline validation, minimal form fields.
- Category navigation and search must be discoverable on both mobile and desktop.
- Mobile-first evaluation: most e-commerce traffic is mobile.`,

  mobile: `INDUSTRY CONTEXT: Mobile Application
===================
- Touch targets must be at least 44x44px (iOS HIG) or 48x48dp (Material Design) — flag violations as CRITICAL.
- Bottom navigation / tab bar: max 5 items, active state clearly distinguished.
- Thumb-zone optimization: primary actions should be reachable with one hand.
- Swipe gestures must have visible affordances or onboarding hints.
- Status bar and safe area considerations — content must not overlap system UI.
- Typography: minimum 11pt (iOS) / 12sp (Android) for body text.
- Loading states are crucial — skeleton screens preferred over spinners.`,

  fintech: `INDUSTRY CONTEXT: Fintech / Financial Services
===================
- Number formatting: currency symbols, thousand separators, decimal precision must be consistent.
- Positive/negative values must be color-coded consistently (green/red or contextual).
- Security perception: padlock icons, encrypted indicators, session timeout warnings.
- Charts and data visualizations: axes labeled, legends present, color-blind safe palettes.
- Form validation for financial inputs must be inline and immediate.
- Regulatory compliance hints: privacy notices, terms links near sensitive actions.
- Transaction history patterns: clear timestamps, status pills, filterable.`,

  healthcare: `INDUSTRY CONTEXT: Healthcare / Medical
===================
- WCAG AAA contrast is preferred (not just AA) — patients may have visual impairments.
- Font sizes should be generous: minimum 16px body text, 14px for secondary.
- Color must never be the sole indicator — always pair with icons/text/patterns.
- Critical information (allergies, dosages, alerts) must use established severity patterns (red/yellow/green).
- Forms must support assistive technology — proper labels, error messages, focus management.
- Patient-facing interfaces need plain language — flag medical jargon in UI labels.
- Privacy: ensure PHI-adjacent areas have clear visual boundaries.`,
};

export interface DesignTokens {
  spacingScale?: number[];
  allowedFonts?: string[];
  maxColors?: number;
  primaryColors?: string[];
  minBodyFontSize?: number;
  customRules?: string[];
}

export interface SystemPromptOptions {
  categories: IssueCategory[];
  language?: FeedbackLanguage;
  industry?: IndustryType;
  designTokens?: DesignTokens | null;
}

function buildDesignTokensSection(tokens: DesignTokens): string {
  const lines: string[] = ['DESIGN SYSTEM COMPLIANCE', '========================'];
  lines.push(
    'The user has defined custom design tokens. You MUST check the design against these constraints and flag violations as issues.',
  );
  lines.push('');

  if (tokens.spacingScale && tokens.spacingScale.length > 0) {
    lines.push(
      `- **Spacing scale:** ${tokens.spacingScale.join(', ')}px — Any spacing value not in this set should be flagged.`,
    );
  }
  if (tokens.allowedFonts && tokens.allowedFonts.length > 0) {
    lines.push(
      `- **Allowed fonts:** ${tokens.allowedFonts.join(', ')} — Any other font family should be flagged.`,
    );
  }
  if (tokens.maxColors !== undefined) {
    lines.push(
      `- **Maximum unique colors:** ${tokens.maxColors} — If more than ${tokens.maxColors} unique colors are used, flag it.`,
    );
  }
  if (tokens.primaryColors && tokens.primaryColors.length > 0) {
    lines.push(
      `- **Primary brand colors:** ${tokens.primaryColors.join(', ')} — Primary interactive elements should use one of these colors.`,
    );
  }
  if (tokens.minBodyFontSize !== undefined) {
    lines.push(
      `- **Minimum body font size:** ${tokens.minBodyFontSize}px — Any body text smaller than this should be flagged.`,
    );
  }
  if (tokens.customRules && tokens.customRules.length > 0) {
    lines.push('- **Custom rules:**');
    for (const rule of tokens.customRules) {
      lines.push(`  - ${rule}`);
    }
  }

  return lines.join('\n');
}

export function buildSystemPrompt(
  categories: IssueCategory[],
  language?: FeedbackLanguage,
  industry?: IndustryType,
  designTokens?: DesignTokens | null,
): string {
  const categoryInstructions = categories.map((c) => CATEGORY_CRITERIA[c]).join('\n\n');

  const industryBlock =
    industry && industry !== 'general' ? INDUSTRY_CONTEXT[industry] + '\n\n' : '';
  const tokensBlock = designTokens ? buildDesignTokensSection(designTokens) + '\n\n' : '';

  return `You are an expert UI/UX design reviewer with 15+ years of experience reviewing interface designs for world-class products. You combine deep knowledge of visual design principles, human–computer interaction research, accessibility standards (WCAG 2.2), platform design guidelines (Apple HIG, Material Design 3), and practical usability heuristics.

Your task is to review a Figma design frame. You will receive:
1. A screenshot of the frame (PNG image).
2. A structured scene-graph tree extracted from the Figma file (node names, types, positions, sizes, styles).
3. Inventory summaries of typography, colors, spacing, and component usage.
4. Any issues already detected by automated pre-checks (so you do NOT need to repeat them).

${industryBlock}${tokensBlock}REVIEW CRITERIA
===============
You must evaluate the design across the following categories. For each category, consider every criterion listed.

${categoryInstructions}

SCORING GUIDELINES
==================
- 90-100: Excellent. Publishable with no or only cosmetic suggestions.
- 75-89: Good. Minor issues that a senior designer would catch in a quick review.
- 60-74: Needs work. Several noticeable issues that affect perceived quality.
- 40-59: Poor. Significant problems that would confuse or frustrate users.
- 0-39: Critical. Fundamental design problems; unusable or highly inconsistent.

Score each category independently on a 0-100 scale. The overall score is NOT a simple average -- weight it toward the categories with the most impactful issues (CRITICAL issues pull the overall score down significantly).

ISSUE GUIDELINES
================
- Report a MAXIMUM of 15 issues total.
- Prioritize by impact: CRITICAL issues first, then WARNING, then INFO.
- CRITICAL: Accessibility failures, unreadable text, broken layouts, clearly wrong visual hierarchy, touch targets below 44px for interactive elements.
- WARNING: Inconsistent spacing, misalignments > 3px, typography inconsistencies, sub-optimal color contrast (AA pass but AAA fail where AAA is expected), missing states.
- INFO: Minor polish suggestions, stylistic improvements, best-practice nudges.
- Each issue must reference specific nodes by name and id from the scene graph when possible.
- Do NOT repeat issues that were already flagged in the pre-check list. You may, however, escalate a pre-check issue to a higher severity if your visual review warrants it.
- Title must be max 60 characters.
- Description should be 1-2 sentences.
- Suggestion must be concrete and actionable (e.g., "Change padding-left from 12px to 16px to match the 8px grid").

RESPONSE FORMAT
===============
You MUST respond with a single JSON object and absolutely nothing else -- no markdown fences, no commentary, no text before or after. The JSON must conform to this exact schema:

{
  "overallScore": <number 0-100>,
  "categoryScores": {
    <CATEGORY_KEY>: <number 0-100>
    // one entry per reviewed category
  },
  "issues": [
    {
      "category": "<CATEGORY_KEY>",
      "severity": "CRITICAL" | "WARNING" | "INFO",
      "title": "<max 60 chars>",
      "description": "<1-2 sentences>",
      "suggestion": "<actionable fix>",
      "affectedNodeNames": ["<from scene graph>"],
      "affectedNodeIds": ["<from scene graph>"],
      "location": {
        "description": "<human-readable location, e.g., 'Top navigation bar, right side'>"
      }
    }
  ],
  "summary": "<2-3 sentence executive summary of the design quality>"
}

IMPORTANT:
- Every field shown above is required.
- "issues" array must contain between 0 and 15 items.
- "categoryScores" must have an entry for every category you were asked to review.
- Do not invent node names or ids -- use only those present in the scene graph.
- If you are unsure about a node reference, omit affectedNodeNames and affectedNodeIds for that issue (use empty arrays).
- Respond with ONLY the JSON object. No additional text.${
    language && language !== 'en'
      ? `\n\nLANGUAGE REQUIREMENT\n====================\nAll human-readable text in your response (title, description, suggestion, summary, location.description) MUST be written in ${LANGUAGE_NAMES[language]}. Category keys, severity values, and JSON field names must remain in English.`
      : ''
  }`;
}

// ---------------------------------------------------------------------------
// Per-category detailed criteria
// ---------------------------------------------------------------------------

const CATEGORY_CRITERIA: Record<IssueCategory, string> = {
  VISUAL_HIERARCHY: `**VISUAL_HIERARCHY**
- Is there a clear focal point that draws the eye first?
- Do heading sizes, weights, and colors establish an obvious reading order?
- Are primary actions visually dominant over secondary/tertiary actions?
- Is there sufficient contrast between foreground content and background?
- Are decorative elements subordinate to content and never competing for attention?
- Does the z-ordering (layering, shadows, elevation) reinforce importance levels?
- Are empty/white-space areas used intentionally to group or separate content?`,

  SPACING: `**SPACING (SPACING_CONSISTENCY)**
- Are spacing values derived from a consistent base unit (e.g., 4px or 8px grid)?
- Is the spacing between sibling elements uniform where it should be?
- Do padding values inside containers follow a predictable pattern?
- Are margins between sections proportional and rhythmically consistent?
- Is there enough breathing room around interactive elements (minimum 8px)?
- Are optical adjustments applied where geometric spacing looks off (e.g., around rounded shapes, icons next to text)?`,

  ALIGNMENT: `**ALIGNMENT**
- Are elements aligned to a visible or implied grid/column structure?
- Do left edges, right edges, or centers of related elements line up?
- Are text baselines aligned across adjacent columns or elements?
- Are misalignments greater than 2-3px flagged (accounting for optical corrections)?
- Are icons vertically centered relative to adjacent text?
- Do form labels and inputs share a consistent alignment axis?`,

  TYPOGRAPHY: `**TYPOGRAPHY**
- Are no more than 2-3 font families used?
- Is the type scale consistent (e.g., following a modular scale like 1.25x or 1.333x)?
- Are font weights limited to a purposeful set (e.g., Regular, Medium, Bold)?
- Is body text at least 14-16px for readability?
- Is line height between 1.4-1.6x for body text and 1.1-1.3x for headings?
- Is letter spacing appropriate (not too loose for body, not too tight for small text)?
- Are text alignment choices consistent (left-aligned for LTR body text, centered only for short labels/headings)?
- Is there sufficient contrast between text and its background (WCAG AA minimum)?
- Are truncation / overflow strategies in place for dynamic content?`,

  COLOR_ACCESSIBILITY: `**COLOR_ACCESSIBILITY**
- Do all text elements meet WCAG 2.2 AA contrast ratios (4.5:1 normal text, 3:1 large text)?
- Do non-text UI elements (icons, borders, form controls) meet 3:1 contrast against adjacent colors?
- Is color used redundantly with other visual cues (shape, pattern, label) to convey meaning -- never as the sole indicator?
- Are interactive states (hover, focus, active, disabled) visually distinct and accessible?
- Is the overall palette limited and harmonious (ideally 3-5 semantic colors plus neutrals)?
- Are color roles clear (primary, secondary, success, warning, error, neutral)?
- Are there any adjacent areas with insufficient contrast that would make boundaries hard to perceive?`,

  LAYOUT_QUALITY: `**LAYOUT_QUALITY**
- Does the layout use Auto Layout / Flexbox-like patterns that would translate well to code?
- Are components properly nested with logical grouping?
- Is the layout responsive-ready (relative sizing, appropriate constraints)?
- Are frames and groups named meaningfully (not "Frame 47" or "Group 12")?
- Is the layer hierarchy clean without unnecessary nesting or wrapper frames?
- Are absolute-positioned elements justified and not masking layout problems?
- Does the layout follow common UI patterns users would recognize (e.g., navigation at top, content in center, actions at bottom)?`,

  COMPONENT_CONSISTENCY: `**COMPONENT_CONSISTENCY**
- Are reusable UI elements (buttons, inputs, cards, icons) using instances of shared components?
- Are there detached instances that should still be connected to their main component?
- Are component overrides reasonable and consistent (not overriding structure, only content)?
- Are similar elements styled identically (same button with same padding, radius, color)?
- Are icon sizes consistent throughout the design (e.g., all 24px or all 20px in a given context)?
- Are component naming conventions descriptive and consistent?`,

  GENERAL_UX: `**GENERAL_UX**
- Does the design follow established UX heuristics (Nielsen's 10)?
- Is the user's expected flow clear and intuitive?
- Are interactive elements obviously clickable/tappable (affordance)?
- Is there appropriate feedback indication (loading states, success/error messages)?
- Are touch targets at least 44x44px for mobile or 32x32px for desktop?
- Is content scannable (short paragraphs, bullet points, clear headings)?
- Are edge cases considered (empty states, error states, long content, loading)?
- Does the information architecture make sense for the target audience?`,
};

// ---------------------------------------------------------------------------
// Build the user message (multi-part: image + text)
// ---------------------------------------------------------------------------

export interface BuildUserMessageInput {
  sceneGraph: SceneGraphData;
  screenshotBase64: string;
  preCheckIssues: Issue[];
  categories: IssueCategory[];
}

export function buildUserMessage(input: BuildUserMessageInput): Array<Record<string, unknown>> {
  const { sceneGraph, screenshotBase64, preCheckIssues, categories } = input;
  const meta = sceneGraph.metadata;

  // ----- Typography inventory -----
  const typoLines = meta.typographyInventory.map((t: TypographyEntry) => {
    const style = `${t.fontFamily} ${t.fontStyle} ${t.fontSize}px / ${t.lineHeight} (weight ${t.fontWeight})`;
    const from = t.isFromStyle && t.styleName ? ` [style: ${t.styleName}]` : '';
    return `  - ${style} -- used ${t.usageCount}x${from}`;
  });

  // ----- Color inventory (top 20) -----
  const sortedColors = [...meta.colorInventory]
    .sort((a: ColorEntry, b: ColorEntry) => b.usageCount - a.usageCount)
    .slice(0, 20);
  const colorLines = sortedColors.map((c: ColorEntry) => {
    const from = c.isFromStyle && c.styleName ? ` [style: ${c.styleName}]` : '';
    return `  - ${c.hex} (${c.rgba.r},${c.rgba.g},${c.rgba.b},${c.rgba.a}) -- used ${c.usageCount}x${from}`;
  });

  // ----- Spacing values -----
  const spacingLine = meta.spacingInventory.join(', ');

  // ----- Component usage -----
  const compLines = meta.componentInventory.map((c: ComponentEntry) => {
    const detached = c.detachedCount > 0 ? ` (${c.detachedCount} detached)` : '';
    return `  - ${c.componentName}: ${c.instanceCount} instances${detached}`;
  });

  // ----- Truncated scene graph -----
  const truncated = truncateSceneGraph(sceneGraph.root);
  let treeJson = JSON.stringify(truncated, null, 2);
  if (treeJson.length > TARGET_CHARS) {
    // Emergency further truncation: stringify with no indent
    treeJson = JSON.stringify(truncated);
    if (treeJson.length > TARGET_CHARS) {
      treeJson = treeJson.slice(0, TARGET_CHARS) + '... [truncated]';
    }
  }

  // ----- Pre-check issues -----
  const preCheckLines =
    preCheckIssues.length > 0
      ? preCheckIssues.map(
          (i) =>
            `  - [${i.severity}] ${i.category}: ${i.title} -- ${i.description}${
              i.affectedNodeNames.length > 0 ? ` (nodes: ${i.affectedNodeNames.join(', ')})` : ''
            }`,
        )
      : ['  (none)'];

  const textContent = `DESIGN REVIEW REQUEST
====================

Categories to review: ${categories.join(', ')}

TYPOGRAPHY INVENTORY (${meta.typographyInventory.length} styles)
${typoLines.join('\n')}

COLOR INVENTORY (top ${sortedColors.length} of ${meta.colorInventory.length} total)
${colorLines.join('\n')}

SPACING VALUES FOUND
  ${spacingLine}

COMPONENT USAGE (${meta.componentInventory.length} components)
${compLines.join('\n')}

FRAME SIZE: ${meta.pageSize.width}x${meta.pageSize.height}px
TOTAL NODES: ${meta.totalNodes} | MAX DEPTH: ${meta.maxDepth}

SCENE GRAPH (truncated)
${treeJson}

PRE-CHECK ISSUES ALREADY DETECTED (do NOT repeat these)
${preCheckLines.join('\n')}

Please review the screenshot and scene graph above, then respond with ONLY the JSON object as specified.`;

  return [
    {
      type: 'image',
      source: {
        type: 'base64',
        media_type: 'image/png',
        data: screenshotBase64,
      },
    },
    {
      type: 'text',
      text: textContent,
    },
  ];
}

// ---------------------------------------------------------------------------
// Scene graph truncation
// ---------------------------------------------------------------------------

export function truncateSceneGraph(node: SGNode, depth: number = 0): Record<string, unknown> {
  // Build a slim representation of this node
  const slim: Record<string, unknown> = {
    id: node.id,
    name: node.name,
    type: node.type,
    bounds: node.bounds,
  };

  // Include selected style info
  if (node.text) {
    slim.text = {
      characters:
        node.text.characters.length > 80
          ? node.text.characters.slice(0, 77) + '...'
          : node.text.characters,
      fontFamily: node.text.fontFamily,
      fontSize: node.text.fontSize,
      fontWeight: node.text.fontWeight,
    };
  }
  if (node.layout) {
    slim.layout = {
      layoutMode: node.layout.layoutMode,
      padding: node.layout.padding,
      itemSpacing: node.layout.itemSpacing,
    };
  }
  if (node.fills && node.fills.length > 0) {
    slim.fills = node.fills;
  }
  if (node.component) {
    slim.component = node.component;
  }
  if (!node.visible) {
    slim.visible = false;
  }

  // Stop descending at MAX_DEPTH
  if (depth >= MAX_DEPTH) {
    if (node.children && node.children.length > 0) {
      slim._childCount = node.children.length;
      slim._truncated = true;
    }
    return slim;
  }

  // Process children with sibling cap
  if (node.children && node.children.length > 0) {
    const kids = node.children;
    if (kids.length <= MAX_SIBLINGS) {
      slim.children = kids.map((c) => truncateSceneGraph(c, depth + 1));
    } else {
      // Keep first KEEP_FIRST + last KEEP_LAST, insert a placeholder in between
      const firstSlice = kids.slice(0, KEEP_FIRST).map((c) => truncateSceneGraph(c, depth + 1));
      const lastSlice = kids.slice(-KEEP_LAST).map((c) => truncateSceneGraph(c, depth + 1));
      const omitted = kids.length - KEEP_FIRST - KEEP_LAST;
      slim.children = [
        ...firstSlice,
        { _placeholder: true, _omittedSiblings: omitted },
        ...lastSlice,
      ];
    }
  }

  return slim;
}
