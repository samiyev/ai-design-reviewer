# AI Design Reviewer

AI-powered design review plugin for Figma -- get instant, actionable feedback on your designs directly on the canvas.

![Build](https://img.shields.io/badge/build-passing-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)
![Figma](https://img.shields.io/badge/Figma-plugin-blueviolet)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6)

---

## Features

- **AI-powered design review** across 8 categories using Google Gemini (Flash and Pro)
- **Deterministic pre-checks** -- spacing grid, alignment snapping, and WCAG contrast validation run locally before AI analysis
- **Canvas annotations** -- highlights, severity badges, and callout lines rendered directly on the Figma canvas
- **Score ring** with per-category breakdown so you see exactly where a design excels or needs work
- **Freemium tiers**:
  - **Free** -- Gemini Flash, 3 review categories
  - **Pro** -- Gemini Pro, all 8 categories
  - **Team** -- shared usage pool, admin dashboard

---

## Architecture

```
+------------------+    postMessage    +----------------+     fetch      +------------------+
|  Figma Sandbox   | <===============> |   UI (iframe)  | ============> |  Express Backend |
|  (plugin thread) |                   |   React SPA    |               |  /api/v1/*       |
|                  |                   |                |               |                  |
|  - scene graph   |                   |  - 4 screens   |               |  - auth / rate   |
|  - analyzers     |                   |  - 4 components|               |    limiting      |
|  - annotations   |                   |  - score ring  |               |  - prompt builder|
+------------------+                   +----------------+               |  - Gemini API    |
                                                                       +------------------+
                                                                              |
                                                                              v
                                                                       +------------------+
                                                                       |  Google Gemini   |
                                                                       |  API             |
                                                                       +------------------+
```

Figma plugins run in a **dual-thread model**:

1. **Sandbox thread** -- has full access to the Figma scene graph (nodes, styles, layout) but no DOM or network access. Communicates with the UI via `figma.ui.postMessage`.
2. **UI thread** -- an iframe that renders the React interface. It receives design data from the sandbox, sends it to the backend for AI analysis, and posts annotation commands back to the sandbox.

---

## Quick Start

### Prerequisites

- Node.js 20+
- npm
- Figma desktop app

### Setup

```bash
# 1. Clone the repository
git clone https://github.com/your-org/ai-design-reviewer.git
cd ai-design-reviewer

# 2. Install frontend dependencies
npm install

# 3. Install backend dependencies
cd backend && npm install && cd ..

# 4. Configure environment
cp .env.example .env
# Edit .env and set GEMINI_API_KEY (or ANTHROPIC_API_KEY for Claude fallback)

# 5. Start plugin dev server (watches sandbox + UI)
npm run dev

# 6. In a separate terminal, start the API server
npm run dev:backend
```

### Load in Figma

1. Open the Figma desktop app
2. Go to **Plugins > Development > Import plugin from manifest...**
3. Select the `manifest.json` file in the project root
4. Open any design file and run the plugin from the menu

---

## Environment Variables

Create a `.env` file in the project root (see `.env.example` for the full list):

| Variable            | Required  | Default       | Description                                                   |
| ------------------- | --------- | ------------- | ------------------------------------------------------------- |
| `PORT`              | No        | `3001`        | Backend server port                                           |
| `NODE_ENV`          | No        | `development` | Node environment (`development` / `production`)               |
| `AI_PROVIDER`       | No        | `claude`      | AI provider: `"gemini"` or `"claude"`                         |
| `GEMINI_API_KEY`    | **Yes**\* | --            | Google Gemini API key                                         |
| `ANTHROPIC_API_KEY` | **Yes**\* | --            | Anthropic API key (if using Claude)                           |
| `VALID_API_KEYS`    | **Yes**   | --            | Plugin user API keys with tiers (format: `key:tier,key:tier`) |

\* One of `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` is required depending on `AI_PROVIDER`.

---

## Scripts

### Root (`package.json`)

| Script          | Command                 | Description                                 |
| --------------- | ----------------------- | ------------------------------------------- |
| `dev`           | `npm run dev`           | Watch-build sandbox + UI concurrently       |
| `dev:sandbox`   | `npm run dev:sandbox`   | Watch-build sandbox only                    |
| `dev:ui`        | `npm run dev:ui`        | Watch-build UI only                         |
| `build`         | `npm run build`         | Production build (sandbox + UI)             |
| `build:backend` | `npm run build:backend` | Compile backend TypeScript                  |
| `dev:backend`   | `npm run dev:backend`   | Start backend with hot reload (`tsx watch`) |
| `typecheck`     | `npm run typecheck`     | Run TypeScript type checking                |
| `test`          | `npm run test`          | Run tests with Vitest                       |

### Backend (`backend/package.json`)

| Script  | Command         | Description                      |
| ------- | --------------- | -------------------------------- |
| `dev`   | `npm run dev`   | Start dev server with hot reload |
| `build` | `npm run build` | Compile TypeScript to `dist/`    |
| `start` | `npm run start` | Run compiled production server   |

---

## Review Categories

| #   | Category             | Description                                          | Tier |
| --- | -------------------- | ---------------------------------------------------- | ---- |
| 1   | **Spacing & Layout** | Grid alignment, consistent padding and margins       | Free |
| 2   | **Color & Contrast** | WCAG AA/AAA compliance, color harmony                | Free |
| 3   | **Typography**       | Font hierarchy, readability, scale consistency       | Free |
| 4   | **Alignment**        | Element alignment, visual balance, snap-to-grid      | Pro  |
| 5   | **Consistency**      | Reuse of styles, component consistency across frames | Pro  |
| 6   | **Responsiveness**   | Auto-layout usage, adaptability hints                | Pro  |
| 7   | **Accessibility**    | Touch targets, focus order, semantic grouping        | Pro  |
| 8   | **Visual Hierarchy** | Information flow, emphasis, scannability             | Pro  |

Free tier includes categories 1--3 using Gemini Flash. Pro and Team tiers unlock all 8 categories using Gemini Pro.

---

## API Reference

### `POST /api/v1/analyze`

Submit design data for AI review.

**Headers**

```
Authorization: Bearer <API_KEY>
Content-Type: application/json
```

**Request Body**

```json
{
  "nodes": [
    {
      "id": "1:23",
      "type": "FRAME",
      "name": "Hero Section",
      "width": 1440,
      "height": 800,
      "children": [],
      "fills": [],
      "strokes": [],
      "effects": []
    }
  ],
  "categories": ["spacing", "color", "typography"],
  "context": "Landing page hero for a SaaS product"
}
```

**Response (200)**

```json
{
  "score": 78,
  "categories": [
    {
      "name": "spacing",
      "score": 82,
      "issues": [
        {
          "nodeId": "1:23",
          "severity": "warning",
          "message": "Inconsistent vertical spacing between heading and subheading (24px vs 16px elsewhere)",
          "suggestion": "Use 16px vertical spacing to match the rest of the layout"
        }
      ]
    }
  ],
  "summary": "Good foundation with consistent typography. Address spacing inconsistencies and contrast issues for a polished result."
}
```

**Error Responses**

| Status | Description                |
| ------ | -------------------------- |
| `401`  | Missing or invalid API key |
| `429`  | Rate limit exceeded        |
| `500`  | Internal server error      |

### `GET /api/v1/health`

Health check endpoint. Returns `{ "status": "ok" }`.

---

## Deployment

### Backend (Railway / Fly.io)

The Express backend can be deployed to any Node.js hosting platform.

**Railway**

```bash
# Install Railway CLI
npm i -g @railway/cli

# Login and deploy
railway login
railway init
railway up
```

Set environment variables in the Railway dashboard (`GEMINI_API_KEY`, `VALID_API_KEYS`, `NODE_ENV=production`).

**Fly.io**

```bash
# Install Fly CLI and deploy
fly launch
fly secrets set GEMINI_API_KEY=AIza...
fly secrets set VALID_API_KEYS=key1:pro,key2:free
fly deploy
```

After deploying, update the `allowedDomains` in `manifest.json` to point to your production backend URL.

---

## Tech Stack

| Layer          | Technology                                          |
| -------------- | --------------------------------------------------- |
| Language       | TypeScript 5.7                                      |
| Plugin UI      | React 19                                            |
| Bundler        | Vite 6 (IIFE for sandbox, single-file HTML for UI)  |
| Backend        | Express 4, Helmet, express-rate-limit               |
| AI             | Google Gemini (`@google/genai`), Gemini Flash / Pro |
| Testing        | Vitest                                              |
| Plugin Typings | `@figma/plugin-typings`                             |

---

## License

MIT
