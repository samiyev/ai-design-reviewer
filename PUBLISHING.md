# Figma Plugin Publishing Checklist

## Pre-submission

### Assets needed

- [ ] Plugin icon: 128x128 PNG (transparent bg, visible on dark/light)
- [ ] Cover image: 1920x960 PNG (shows plugin in action)
- [ ] Screenshots: 3-5 showing key flows (home, analyzing, results, annotations)

### manifest.json

- [ ] Replace `"id": "REPLACE_WITH_FIGMA_PLUGIN_ID"` with real Plugin ID from Figma Dashboard
- [ ] Verify `networkAccess.allowedDomains` matches production backend URL
- [ ] Verify `networkAccess.reasoning` explains data flow clearly

### Build verification

- [ ] `npm run build` produces `dist/sandbox/code.js` and `dist/ui/index.html`
- [ ] Plugin loads via Figma > Plugins > Development > Import plugin from manifest
- [ ] Select frame → Analyze → verify results appear
- [ ] "Show on Canvas" creates annotations correctly
- [ ] Settings screen saves/loads API key from clientStorage
- [ ] Error states work (no selection, no API key, network error)

### Backend

- [ ] Production backend deployed and accessible at `api.aidesignreviewer.com`
- [ ] CORS allows `https://www.figma.com` and `https://figma.com`
- [ ] Health check returns 200: `curl https://api.aidesignreviewer.com/api/v1/health`
- [ ] SSL certificate valid

---

## Figma Community Description

**Tagline:** AI-powered design review — get instant feedback on spacing, alignment, accessibility, and more.

**Description:**

AI Design Reviewer analyzes your Figma frames using Google Gemini and provides actionable design feedback across 8 categories:

**What it checks:**

- Spacing Consistency — 4/8px grid compliance, asymmetric padding
- Alignment — pixel-level misalignment detection
- Typography — style count, hierarchy clarity, readability
- Color & Accessibility — WCAG AA/AAA contrast ratios
- Visual Hierarchy — focal points, CTA prominence
- Layout Quality — auto-layout usage, nesting depth
- Component Consistency — detached instances, single-use components
- General UX — touch targets, information density, scannability

**How it works:**

1. Select any frame on your canvas
2. Choose which categories to review
3. Click "Analyze" — pre-checks run instantly, AI review takes ~15s
4. Browse issues by severity with descriptions and suggestions
5. Click "Show on Canvas" to highlight issues directly on your design

**Features:**

- Overall design score (0-100) with category breakdowns
- Deterministic pre-checks (instant) + AI vision analysis
- Canvas annotations with numbered badges and callout cards
- Export review as Markdown report
- Supports dark mode

**Pricing:**

- Free: 10 reviews/month, 3 categories
- Pro ($12/mo): 200 reviews/month, all 8 categories, Gemini Pro, annotations
- Team ($8/user/mo): Unlimited reviews, shared history

**Privacy:** Your design data is sent to our backend for AI analysis only. Screenshots and scene graphs are not stored after analysis is complete. API keys are stored locally in Figma's clientStorage.

---

## Submission Steps

1. Go to https://figma.com/developers
2. Click "Create a plugin" → "Figma design"
3. Copy the Plugin ID from the URL
4. Update `manifest.json` with the Plugin ID
5. Rebuild: `npm run build`
6. In Figma: Plugins > Development > Import plugin from manifest
7. Test thoroughly (all screens, error states, dark mode)
8. Go back to figma.com/developers, fill in:
   - Name: "AI Design Reviewer"
   - Tagline (from above)
   - Description (from above)
   - Upload icon, cover, screenshots
   - Category: "Design Tools" or "Accessibility"
   - Tags: design review, AI, accessibility, spacing, alignment, typography
9. Submit for review (typically 3-7 business days)

---

## Post-launch

- [ ] Monitor Figma Community page for comments/ratings
- [ ] Set up uptime monitoring for backend
- [ ] Prepare for initial user feedback (1-2 week response cycle)
