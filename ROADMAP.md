# AI Design Reviewer — Roadmap

> Figma-плагин для AI-powered дизайн-ревью. Freemium SaaS продукт.
> Последнее обновление: 2026-03-01

---

## Статус проекта: 99% → MVP Launch

CLI tool, generic webhooks, review search/filters, Lemon Squeezy billing, review sharing, quota warnings, GDPR deletion, password change, CSV export, activity log, email verification, login lockout, token invalidation, admin user management, review tagging, review pinning, usage history, personal stats, profile update, notification preferences, webhook test, review archiving, audit logging, bulk operations, GDPR data export, review comments, saved filters, notification scheduler, webhook dispatch with HMAC signatures, webhook delivery tracking, review assignments, due dates, Zod input validation (wired across all routes), proactive quota status, webhook retry with exponential backoff, @mention notifications, real notification emails, query parameter validation with Zod, compound database indexes, webhook event sync (6 events), fire-and-forget error tracking, node-cron scheduler, admin scheduler trigger, AuditLog TTL (90-day auto-cleanup), configurable rate/usage limits, cron job health tracking, per-route body size limits, CSRF double-submit cookie, AI circuit breaker with retry, request timeouts, idempotency key support, HTML sanitization (stored XSS prevention), streaming exports (cursor-based), billing webhook idempotency.
All code features complete. 387 tests, 13 files. Осталось: deployment, Figma submission, marketing (manual steps only).

---

## PHASE 1: Core Implementation ✅ DONE

Вся бизнес-логика плагина реализована и билдится.

### 1.1 Scaffold & Config ✅

- [x] `package.json` — root + backend
- [x] `tsconfig.json` — root + backend
- [x] `vite.config.sandbox.ts` — IIFE build → `code.js` (21 KB)
- [x] `vite.config.ui.ts` — React single-file → `index.html` (214 KB)
- [x] `manifest.json` — Figma plugin manifest

### 1.2 Shared Types & Constants ✅

- [x] `src/shared/types/issues.ts` — Issue, IssueSeverity, IssueCategory
- [x] `src/shared/types/analysis.ts` — SceneGraphData, SGNode, 70+ полей
- [x] `src/shared/types/messages.ts` — Sandbox ↔ UI message protocol
- [x] `src/shared/constants.ts` — spacing scale, WCAG thresholds, limits
- [x] `src/shared/utils.ts` — tree walker, ID generator

### 1.3 Figma Sandbox ✅

- [x] `src/sandbox/main.ts` — entry point, message routing, selection listener
- [x] `src/sandbox/analyzer/scene-graph-extractor.ts` — полный обход дерева, inventory building
- [x] `src/sandbox/exporter/screenshot.ts` — PNG export через exportAsync
- [x] `src/sandbox/analyzer/index.ts` — orchestrator для всех анализаторов

### 1.4 Deterministic Pre-Check Analyzers (6 шт.) ✅

- [x] `spacing-analyzer.ts` — 4/8px grid check, asymmetric padding
- [x] `alignment-analyzer.ts` — sibling near-miss detection (3px tolerance)
- [x] `typography-analyzer.ts` — style count, tiny text, near-duplicate sizes
- [x] `color-analyzer.ts` — WCAG AA/AAA contrast, palette size, unstyled colors
- [x] `layout-analyzer.ts` — missing auto-layout, deep nesting, fixed-frame heuristics
- [x] `component-analyzer.ts` — detached instances, single-use components

### 1.5 Canvas Annotation System ✅

- [x] `src/sandbox/annotator/index.ts` — create/clear annotation frames
- [x] `src/sandbox/annotator/shapes.ts` — highlight rects, numbered badges, callout cards

### 1.6 React UI (6 экранов, 4 компонента) ✅

- [x] `App.tsx` — screen router, state management, message bridge
- [x] `HomeScreen.tsx` — frame selection, category toggles, analyze button
- [x] `AnalyzingScreen.tsx` — spinner, progress bar, cancel
- [x] `ResultsScreen.tsx` — score ring, category filters, issue list, canvas annotations
- [x] `SettingsScreen.tsx` — API key, plan info
- [x] `HistoryScreen.tsx` — paginated review history, score pills, delete, pagination
- [x] `ScoreRing.tsx` — SVG donut chart с цветовой шкалой
- [x] `IssueCard.tsx` — expandable card с severity, suggestion, focus button
- [x] `CategoryBadge.tsx` — pill-style filter с count
- [x] `SeverityIndicator.tsx` — color-coded icon

### 1.7 Backend API ✅

- [x] `backend/src/index.ts` — Express + Helmet + CORS + JSON (10MB limit)
- [x] `backend/src/routes/analyze.ts` — POST /api/v1/analyze с retry на malformed JSON
- [x] `backend/src/routes/health.ts` — GET /api/v1/health
- [x] `backend/src/services/claude-provider.ts` — Anthropic SDK, tier-based model selection
- [x] `backend/src/services/prompt-builder.ts` — full system prompt (8 категорий, JSON schema)
- [x] `backend/src/services/ai-provider.ts` — provider interface
- [x] `backend/src/middleware/auth.ts` — X-Api-Key validation, tier mapping
- [x] `backend/src/middleware/rate-limiter.ts` — 5/60/200 req/hour по тарифам
- [x] `backend/src/middleware/usage-tracker.ts` — monthly limits (in-memory)

---

## PHASE 2: Production Readiness ✅ DONE

Что нужно сделать перед первым пользователем.

### 2.1 Developer Experience

- [x] `.gitignore` — node_modules, dist, .env, .DS_Store ✅
- [x] `.env.example` — документация env-переменных (ANTHROPIC_API_KEY, VALID_API_KEYS, PORT, ALLOWED_ORIGINS) ✅
- [x] `README.md` — setup, development workflow, architecture, API reference, deployment guide ✅
- [x] ESLint + Prettier конфигурация (flat config, typescript-eslint, react-hooks, prettier integration) ✅
- [x] Husky + lint-staged для pre-commit hooks (eslint --fix + prettier --write on staged files) ✅

### 2.2 Testing

- [x] Unit tests для analyzers (spacing, alignment, typography, color, layout, component) — 35 тестов, 100% pass ✅
  - Mock SceneGraphData helpers в `tests/helpers/mock-scene-graph.ts`
  - Vitest конфиг в `vitest.config.ts`
- [x] Unit tests для `prompt-builder.ts` — 24 теста: truncateSceneGraph (depth cap, sibling cap, text truncation, layout/fills/visibility), buildSystemPrompt (categories, scoring, schema), buildUserMessage (image+text blocks, inventories, pre-checks) ✅
- [x] Unit tests для `analyze.ts` — 33 теста: isValidBase64, base64DecodedLength, validateBody (13 cases), extractJSON (7 cases: direct, fences, braces), estimateCost (5 cases) ✅
- [x] Unit tests для auth — 19 тестов: JWT sign/verify (access, refresh, tamper, tier encoding), password hashing (scrypt, salts, unicode), API key generation (format, uniqueness, hex), SHA-256 key hashing ✅
- [x] Unit tests для analytics — 10 тестов: event buffering, auto-flush at 100, structured JSON output, counters (increment, reset, independent keys) ✅
- [x] Unit tests для email service — 8 тестов: sendEmail console output, structured JSON, password reset (token in body, subject), team invite (team name, inviter, token), welcome email (name, fallback, Pro trial mention) ✅
- [x] Integration test — 24 теста: full HTTP pipeline, error paths, health fields, auth endpoints, reviews, admin guard, OpenAPI spec serving ✅
- [x] E2E smoke test: `scripts/smoke-test.sh` — health, auth, validation, optional full analysis с ANTHROPIC_API_KEY ✅
- [x] Unit tests для cache — 6 тестов: SHA-256 content hash (determinism, uniqueness, empty inputs, complex nested objects) ✅
- [x] Integration tests для streaming, batch, export — 8 тестов: SSE delta/result events, batch tier gating, batch validation, batch results, export auth ✅
- [x] Integration tests для compare, team reviews, language — 7 тестов: compare auth/DB, team reviews auth/fallback, language valid/invalid, OpenAPI Batch 13 endpoints ✅
- [x] Integration tests для issue statuses, team analytics, preferences, industry, severity — 12 тестов ✅
- [x] Unit tests для filterBySeverity — 6 тестов: ALL, WARNING_UP, CRITICAL_ONLY, empty, no severity field ✅
- [x] Unit tests для industry prompts — 9 тестов: each industry, general, language+industry combo ✅
- [x] Integration tests для design tokens, slack, funnel, retention — 11 тестов: PUT/GET design-tokens, slack auth/DB, admin funnel/retention auth/403, design tokens in analyze, OpenAPI Batch 15 ✅
- [x] Unit tests для design tokens в prompt-builder — 5 тестов: spacingScale+fonts+colors, primaryColors+fontSize, customRules, null, combined language+industry+tokens ✅
- [x] Integration tests для HTML export, review workflow, notes, Figma comments — 13 тестов: HTML export auth/DB, review status auth/DB/invalid, notes auth/DB/empty/get, figma-comments auth/DB/missing, OpenAPI Batch 16 ✅
- [x] Integration tests для Jira/Linear export, deep health — 7 тестов: export-issues auth/DB/invalid platform/missing issues, health/deep checks, health/deep DB down, OpenAPI Batch 17 ✅
- [x] Integration tests для review filters, webhooks — 12 тестов: review filters (minScore, frameName, sortBy, combined), webhooks GET/POST/DELETE auth, POST non-HTTPS, OpenAPI Batch 18 ✅
- [x] Integration tests для Lemon Squeezy billing — 6 тестов: checkout 503/invalid plan, portal 503, webhook no sig/invalid sig, OpenAPI LS terminology ✅
- [x] Integration tests для Batch 19 — 8 тестов: review sharing (auth, DB, token validation, no-DB), quota warning, rate limit headers, OpenAPI sharing endpoints ✅
- [x] Integration tests для Batch 20 — 8 тестов: account deletion (auth, DB), password change (auth, validation, short password), CSV export (auth, DB), OpenAPI Batch 20 endpoints ✅
- [x] Integration tests для Batch 21 — 9 тестов: email verification (DB, token, resend), logout-all (auth, DB), admin users (list 403, patch 403, patch invalid), OpenAPI Batch 21 endpoints ✅
- [x] Integration tests для Batch 22 — 10 тестов: review tagging (auth, validation, delete auth), pinning (auth, unpin auth), usage history (auth, empty), personal stats (auth, empty), OpenAPI Batch 22 endpoints ✅
- [x] Integration tests для Batch 23 — 10 тестов: profile update (auth, DB, empty body), notifications (auth, invalid), webhook test (auth, DB), archiving (auth, unarchive auth), OpenAPI Batch 23 endpoints ✅
- [x] Integration tests для Batch 24 — 10 тестов: audit logs (auth, 403), bulk delete (auth, validation), bulk archive (auth), bulk tags (auth, validation), data export (auth, DB), OpenAPI Batch 24 endpoints ✅
- [x] Integration tests для Batch 25 — 13 тестов: review comments (GET/POST/PATCH/DELETE auth, validation), saved filters (GET/POST/DELETE auth, validation), notification test (auth, invalid type, DB), OpenAPI Batch 25 endpoints ✅
- [x] Integration tests для Batch 26 — 10 тестов: webhook secret (POST/GET auth, DB), deliveries (auth, empty), assignment (auth, validation), due-date (auth, invalid date), OpenAPI Batch 26 endpoints ✅
- [x] Integration tests для Batch 27 — 11 тестов: quota status (auth, pro tier, free tier), webhook replay (auth, DB, validation, invalid index), Zod validation (empty text, empty ids, empty filters), OpenAPI Batch 27 endpoints ✅
- [x] Integration tests для Batch 28 — 13 тестов: Zod wired auth (invalid email, short password, missing fields × 3), teams (short name, invalid email, missing token), billing (invalid plan), user settings (short password, empty profile, invalid notifications, invalid severity) ✅
- [x] Integration tests для Batch 29 — 12 тестов: query validation (frameName maxlen, invalid reviewStatus, valid archived, invalid sortBy, valid params), webhook sync (comment_added, review_assigned, unknown event), admin scheduler trigger (non-admin 403, missing job, unknown job), OpenAPI Batch 29 ✅
- [x] Integration tests для Batch 30 — 7 тестов: deep health cron check, circuit breaker check, all 6 health checks, small body accepted, oversized body rejected, CSRF inactive by default, circuit breaker CLOSED state ✅
- [x] Integration tests для Batch 31 — 11 тестов: HTML sanitization (comments, teams, profile), idempotency key (cached response, independent keys), streaming exports (CSV content-type/header, GDPR JSON format), request timeout (fast response), OpenAPI Batch 31 (Idempotency-Key param, 503/504 responses, batch param) ✅
- **Total: 387 tests, 13 test files, 100% pass** ✅

### 2.3 Security Hardening

- [x] CORS: production-only origin restriction через ALLOWED_ORIGINS env var ✅
- [x] Rate limit: IP-based global limiter (30 req/15min) перед auth для защиты от brute-force ✅
- [x] Input validation: sceneGraph max 5MB, screenshot base64 validation, max 10MB ✅
- [x] API key hashing: SHA-256 хэши, truncated ID для логов, plaintext не хранится ✅
- [x] Helmet CSP headers для production (restrictive API-only policy, COEP, COOP, CORP, no-referrer) ✅
- [x] Error sanitization: stack traces скрыты в production ✅
- [x] Email verification: POST /auth/verify-email (SHA-256 hashed token, 24h expiry), POST /auth/resend-verification (enumeration prevention) ✅
- [x] Login lockout: 5 failed attempts → 15-minute lock (HTTP 423), auto-reset on success ✅
- [x] Token invalidation: POST /auth/logout-all — increments tokenVersion, invalidates all refresh tokens ✅
- [x] Admin user management: GET /admin/users (paginated, tier/active/verified/search filters), PATCH /admin/users/:id (deactivate, change tier) ✅
- [x] Audit logging: AuditLog model (action, actor, target, metadata, IP), `logAudit()` service (fire-and-forget), integrated into admin user update, key rotation, account deletion, bulk operations ✅
- [x] Admin audit trail: GET /admin/audit-logs (paginated, filter by action/actorId/targetType/date range) ✅
- [x] Bulk operations: POST /reviews/bulk/delete, /bulk/archive, /bulk/tags (max 50, ownership-verified, audit-logged) ✅
- [x] GDPR data export: POST /me/data-export — full JSON export (profile, reviews, usage, team), Content-Disposition header ✅
- [x] Review comments: Comment model (reviewId, userId, parentCommentId, issueIndex, text), CRUD: GET/POST /reviews/:id/comments, PATCH/DELETE /reviews/:id/comments/:commentId (ownership-enforced, threaded replies, 2000 char limit) ✅
- [x] Saved filters: SavedFilter model (userId, name, filters JSON), CRUD: GET/POST /reviews/filters/saved, DELETE /reviews/filters/saved/:id (max 20 per user) ✅
- [x] Notification scheduler: stubs for sendWeeklyDigests(), sendAnalysisCompleteNotification(), sendSecurityAlert(), POST /me/notifications/test dry-run endpoint ✅
- [x] Webhook dispatch service: `dispatchWebhooks()` with HMAC-SHA256 signatures (X-Signature header), 5s timeout, per-event filtering, lastDelivery tracking ✅
- [x] Webhook signing secret: POST/GET /me/webhooks/secret — generate/rotate/view HMAC secret ✅
- [x] Webhook delivery tracking: WebhookDelivery model (30-day TTL auto-expiry), GET /me/webhooks/:index/deliveries (paginated) ✅
- [x] Review assignments: `assignedTo` (array, max 10) and `dueDate` (optional) on Review model, PATCH /reviews/:id/assign, PATCH /reviews/:id/due-date ✅
- [x] Zod input validation: `validateBody()` middleware factory with Zod v4 schemas for comments, filters, bulk ops, assignments, due dates, tags ✅
- [x] Proactive quota status: GET /me/quota — tier, month, used, limit, remaining, percentUsed, warning (>=80%) ✅
- [x] Webhook retry with exponential backoff: 3 attempts at 60s/5m/30m, `retryFailedWebhooks()` for cron, POST /me/webhooks/:index/replay manual retry ✅
- [x] @mention notifications: parse `@<objectId>` from comment text, dispatch `comment_added`/`review_assigned` webhooks ✅
- [x] Zod validation wired across all routes: 23 schemas total, `validateBody()` middleware on auth (7 endpoints), reviews (9 endpoints), teams (3 endpoints), billing (1 endpoint), admin (1 endpoint), me (4 endpoints) — inline validation removed ✅
- [x] Real notification emails: scheduler.ts stubs replaced with `sendEmail()` calls — weekly digest (HTML table), analysis complete (score emoji), security alerts (lockout/password change/key rotation templates) ✅
- [x] Query parameter validation: `validateQuery()` middleware factory, 3 query schemas (`reviewsQuerySchema`, `auditLogsQuerySchema`, `deliveriesQuerySchema`) with Zod string→number coercion, regex injection prevention (`escapeRegex()`) ✅
- [x] Compound database indexes: Review (`userId+archived+createdAt`, `userId+archived+overallScore`, `userId+tags`, `assignedTo+createdAt`), Comment (`reviewId+issueIndex`), AuditLog (`action+createdAt`, `targetType+createdAt`), WebhookDelivery (`success+retryExhausted+nextRetryAt`) ✅
- [x] Webhook event sync: VALID_WEBHOOK_EVENTS expanded from 4→6 events (added `comment_added`, `review_assigned`), aligned with WebhookEvent type ✅
- [x] Fire-and-forget error tracking: all 10 silent `.catch(() => {})` calls replaced with logged `console.error` across auth, reviews, analyze, me, webhook-dispatch ✅
- [x] Node-cron scheduler: `cron.ts` module with weekly digest (Monday 9am UTC) and webhook retries (every 30s), wired into Express startup + graceful shutdown ✅
- [x] Admin scheduler trigger: POST /admin/scheduler/trigger — manually run `weekly_digest` or `webhook_retries` (admin-only) ✅
- [x] AuditLog TTL: 90-day auto-cleanup via MongoDB TTL index (configurable via AUDIT_LOG_TTL_DAYS env var) ✅
- [x] Configurable rate limits: RATE_LIMIT_FREE/PRO/TEAM, RATE_LIMIT_WINDOW_MS, IP_RATE_LIMIT_MAX/WINDOW_MS, MONTHLY_LIMIT_FREE/PRO — all env-configurable with sane defaults ✅
- [x] Per-route body size limits: /analyze and /batch allow 10MB (screenshots), all other routes capped at 100KB ✅
- [x] CSRF double-submit cookie: optional (CSRF_ENABLED=true), validates X-CSRF-Token header for JWT-authed state-changing requests, API key routes exempt ✅
- [x] AI circuit breaker: tracks consecutive failures, CLOSED→OPEN→HALF_OPEN states, configurable threshold/window/cooldown via env vars, transient retry (1s backoff for 5xx/overloaded errors) ✅
- [x] Cron job health tracking: per-job lastRunAt/lastError/failureCount/stale detection, exposed via /health/deep ✅
- [x] Circuit breaker state in /health/deep: state, recentFailures, lastOpenedAt — reports 'down' when OPEN ✅
- [x] Circuit breaker in batch & SSE: aiCircuitBreaker integrated into POST /analyze/batch and POST /analyze/stream with transient retry ✅
- [x] Request timeout middleware: 30s default, 120s for AI routes (/analyze, /batch), skips SSE streams, configurable via REQUEST_TIMEOUT_MS/REQUEST_TIMEOUT_LONG_MS ✅
- [x] Idempotency-Key header: per-user scoped cache (5-min TTL, max 1000 entries), prevents duplicate POST processing on /analyze and /batch ✅
- [x] Billing webhook idempotency: in-memory Set tracking processed Lemon Squeezy event IDs (max 5000), prevents duplicate subscription updates ✅
- [x] HTML sanitization: `stripHtml()` + `sanitized()` Zod transform applied to all user-generated text fields (comments, displayName, team name, filter name, tags, preferredIndustry, frameName query) ✅
- [x] Streaming CSV export: GET /reviews/export/csv uses Mongoose cursor + res.write() for constant-memory streaming ✅
- [x] Streaming GDPR export: POST /me/data-export streams reviews via cursor, small collections buffered ✅

### 2.4 Observability

- [x] Request logging middleware (method, path, status, duration, user ID, tier) — structured JSON ✅
- [x] Structured JSON logs (console.log(JSON.stringify(entry))) ✅
- [x] Error tracking: @sentry/node integration, SENTRY_DSN env var, setupExpressErrorHandler, no-op without DSN ✅
- [x] API latency metrics: in-memory circular buffer (1000 samples), p50/p95/p99 per endpoint, exposed via /health ✅
- [x] Enhanced health endpoint: DB status, memory (rss/heap), metrics, uptime ✅
- [x] Startup env validation: fatal on missing ANTHROPIC_API_KEY in prod, warnings for optional vars ✅
- [x] Usage dashboard: admin stats endpoint (GET /admin/stats) — users by tier, reviews today/week/month, avg score, category distribution, cost, API metrics ✅
- [x] Email notification service (`backend/src/services/email.ts`): console provider for dev, ready for SendGrid/Resend ✅
  - [x] Password reset emails (HTML + plaintext) ✅
  - [x] Team invite emails (HTML + plaintext) ✅
  - [x] Welcome email on registration (fire-and-forget) ✅
- [x] Request ID middleware: X-Request-Id propagation (accept from client, generate if missing, echo in response) ✅
- [x] Request IDs in structured JSON logs ✅
- [x] Graceful shutdown: SIGTERM/SIGINT → close HTTP → flush analytics → disconnect DB (10s timeout) ✅
- [x] TypeScript strict compilation: backend `tsc --noEmit` clean (0 errors) ✅
- [x] ~~Stripe~~ → Lemon Squeezy migration: checkout, portal, webhook (HMAC-SHA256), variant-based pricing ✅
- [x] Shared constants: eliminated `import.meta` for CommonJS backend compatibility ✅
- [x] OpenAPI 3.0.3 spec: GET /openapi.json — 30+ endpoints documented with schemas, auth, tags ✅
- [x] Gzip compression: `compression` middleware for all responses ✅
- [x] Docker Compose: full-stack (MongoDB + backend) with health checks, JWT_SECRET, EMAIL_PROVIDER ✅
- [x] Docker scripts: `npm run docker:up`, `docker:down`, `docker:logs` ✅
- [x] Health check monitoring: GET /health/deep — 4 checks (database, memory, event loop, AI provider), returns 503 when unhealthy, compatible with UptimeRobot/Better Uptime/Datadog ✅

### 2.5 UI Polish

- [x] React Error Boundary — graceful crash recovery с "Try Again" ✅
- [x] OnboardingScreen — 3-step welcome flow с API key input ✅
- [x] Empty states — congratulatory zero-issues state + filtered category empty state ✅
- [x] Keyboard navigation — aria-expanded on IssueCard, aria-pressed on CategoryBadge, role=list/listitem, aria-labels ✅
- [x] Loading skeleton — skeleton UI с preview результатов (score ring, category badges, issue cards) после 40% прогресса ✅
- [x] Toast notifications — ToastContainer + useToast hook, success/error/info типы, auto-dismiss через 4 сек ✅
- [x] Dark mode — CSS custom properties с @media (prefers-color-scheme: dark), severity/score/success bg переопределения ✅
- [x] Responsive — overflow-x hidden, min-height 0, @media breakpoints 320px/480px, focus-visible ring, skeleton animation ✅

---

## PHASE 3: Deployment & Infrastructure 🟡 80% DONE

### 3.1 Backend Deployment

- [x] `Dockerfile` для backend (multi-stage: build + production) ✅
- [x] `backend/.dockerignore` ✅
- [x] Docker Compose для local development (backend + MongoDB 7) ✅
- [x] Railway config: `railway.toml` + обновлённый `Dockerfile` (multi-stage с shared types, healthcheck) ✅
- [ ] Выбрать хостинг: **Railway** (рекомендуется для MVP) или Fly.io / Render
- [x] CI/CD pipeline (GitHub Actions): lint → typecheck → test → build → smoke test → upload artifacts ✅
- [ ] Environment variables в hosting platform
- [ ] SSL/TLS certificate (автоматический через хостинг)
- [ ] Custom domain: `api.aidesignreviewer.com`
- [ ] Обновить `API_BASE_URL` в `src/shared/constants.ts`
- [ ] Обновить `allowedDomains` в `manifest.json`

### 3.2 Database ✅ DONE

- [x] MongoDB через Mongoose (замена PostgreSQL — быстрее для MVP) ✅
- [x] Модель `User`: apiKeyHash, tier, email, displayName, isActive, timestamps ✅
- [x] Модель `Usage`: userId, month, reviewCount, tokensConsumed, estimatedCost ✅
- [x] Модель `Review`: userId, frameName, frameSize, overallScore, categoryScores, issuesCount, aiModel, tokens, cost, latency ✅
- [x] Graceful fallback: in-memory mode без MongoDB (для dev/tests) ✅
- [x] Auth middleware: MongoDB lookup с env-var fallback ✅
- [x] Usage tracker: MongoDB upsert с atomic $inc ✅
- [x] Review saving: fire-and-forget после успешного анализа ✅
- [x] Seed script: `npm run seed` — 3 dev-пользователя (free/pro/team) ✅
- [x] Compound indexes: userId+month (unique), userId+createdAt (descending) ✅

### 3.3 Figma Plugin Publishing

- [x] `PUBLISHING.md` — полный checklist для submission: assets, build verification, community description, submission steps ✅
- [x] `manifest.json` — обновлён: detailed networkAccess reasoning, capabilities, placeholder для Plugin ID ✅
- [ ] Зарегистрировать аккаунт на [figma.com/developers](https://figma.com/developers)
- [ ] Создать plugin → получить Plugin ID → обновить manifest.json
- [ ] Подготовить assets: icon (128x128), cover image (1920x960), screenshots
- [ ] Тестирование через Figma → Plugins → Development → Import from manifest
- [ ] Подать на review в Figma Community (занимает 3-7 дней)

---

## PHASE 4: Monetization & Billing ✅ 99% DONE

### 4.1 User Authentication

- [x] Регистрация (POST /auth/register): email + password, scrypt hashing, auto API key generation, 7-day Pro trial ✅
- [x] Логин (POST /auth/login): email/password, trial expiry check, auto-downgrade to free ✅
- [x] JWT tokens: access (7d) + refresh (30d), dual auth middleware (Bearer JWT + X-Api-Key) ✅
- [x] Token refresh: POST /auth/refresh с tier sync из DB ✅
- [x] Password reset: POST /auth/forgot-password (SHA-256 token hash, 1h expiry, email enumeration prevention) + POST /auth/reset-password ✅
- [x] User profile: GET /me — profile, usage, recent reviews ✅
- [x] API key rotation: POST /me/rotate-key ✅
- [x] Review history: GET /reviews (paginated), GET /reviews/:id, DELETE /reviews/:id ✅
- [ ] User dashboard web app: /dashboard
- [x] Team accounts: Team model (name, members, invites), POST /teams, GET /teams/me, POST /teams/invite (7-day token), POST /teams/accept, POST /teams/leave ✅

### 4.2 Payment Integration (Lemon Squeezy)

- [x] Lemon Squeezy integration: fetch-based API client, env-based config (API_KEY, STORE_ID, variants, webhook secret) ✅
- [x] Checkout session: POST /billing/checkout-session → Lemon Squeezy Checkout URL (variant-based pricing) ✅
- [x] Customer portal: POST /billing/portal → reads portal URL from subscription object ✅
- [x] Webhook handler: HMAC-SHA256 verification, subscription_created/updated/cancelled/expired/payment_success ✅
- [x] Trial period: 7 дней Pro бесплатно при регистрации ✅
- [x] Raw body parsing для webhook (express.raw before express.json) ✅
- [ ] Billing page в dashboard: current plan, invoices, usage

### 4.3 Tier Enforcement

- [x] Реальный tier lookup из DB (MongoDB User model с tier field) ✅
- [x] Model selection: free → Haiku, pro → Sonnet (в claude-provider.ts) ✅
- [x] Category gating: server-side enforceTierCategories(), free → SPACING/ALIGNMENT/TYPOGRAPHY only ✅
- [x] Tier info в analyze response: analyzedCategories, restrictedCategories, features ✅
- [x] SettingsScreen: plan badge, usage bar, trial countdown, feature checklist, profile from /me ✅
- [x] API client: configurable VITE_API_URL, fetchProfile(), rotateApiKey() ✅
- [x] Canvas annotations: UI-side gating — free users see "Show on Canvas (Pro)" disabled button ✅
- [x] Export report: Markdown report generation + clipboard copy, gated for pro+ ✅
- [x] HomeScreen: tier-aware category toggles — pro-only categories disabled + dimmed for free users ✅
- [x] ResultsScreen: restricted categories banner, pro-gated footer buttons ✅
- [x] App.tsx: userTier state, fetchProfile on settings load, handleExportReport ✅

---

## PHASE 5: Go-to-Market 🟡 75% DONE

### 5.1 Landing Page ✅ 95% DONE

- [x] Static HTML landing page с embedded CSS (`landing/index.html`, 56 KB, 1595 lines) ✅
- [x] Hero section: animated gradient glow, badge with pulse dot, gradient text headline, social proof stats bar ✅
- [x] CSS plugin mockup: realistic UI with SVG score ring (animated stroke-dasharray), category bars, 4 issue cards with severity indicators and category badges — replaces placeholder ✅
- [x] Feature breakdown: 8 карточек с hover top-bar animation, "Instant" / "AI-Powered" tags, staggered reveal ✅
- [x] How it works: 4 шага с connecting gradient line, outer ring on step numbers, responsive grid ✅
- [x] Pricing section: hover lift, gradient badge on featured card, check/dash icons ✅
- [x] Social proof: 3 testimonial cards with quote marks, avatars, roles ✅
- [x] FAQ: 6 questions with HTML `<details>` accordion, smooth open/close ✅
- [x] Waitlist: email capture form (Formspree placeholder), inline input + submit button ✅
- [x] Footer: 4-column grid (brand, product, company, legal), social links, bottom bar ✅
- [x] SEO: title, description, keywords, OG, Twitter Card, JSON-LD structured data (SoftwareApplication schema) ✅
- [x] Dark mode: full CSS custom properties for all sections, cards, badges, mockup, testimonials ✅
- [x] Responsive: 1024px (2-col features), 768px (mobile nav, stacked mockup, 1-col testimonials/pricing), 480px (1-col everything, stacked form) ✅
- [x] Accessibility: skip-to-content link, ARIA labels/roles, focus-visible styles, sr-only utility, reduced-motion support ✅
- [x] Scroll animations: IntersectionObserver-based reveal (fade-up), staggered delays, graceful fallback ✅
- [x] Mobile nav: hamburger toggle button with aria-expanded, click-to-close on link tap ✅
- [ ] Domain: `aidesignreviewer.com`
- [ ] Хостинг: Vercel / Netlify / Cloudflare Pages

### 5.2 Content Marketing

- [ ] Launch post: Figma Community / Twitter / LinkedIn
- [ ] Демо-видео: 2-минутный screencast плагина
- [ ] Блог-пост: "How AI can catch design inconsistencies"
- [ ] Product Hunt launch
- [ ] Figma Community page с screenshots и description

### 5.3 Early Adopter Program

- [ ] Собрать waitlist через landing page
- [ ] Beta invites: 50 дизайнеров с бесплатным Pro (1 месяц)
- [ ] Feedback form / интервью с пользователями
- [ ] Iterative improvements по фидбэку

### 5.4 Analytics

- [x] Server-side event tracking service (`backend/src/services/analytics.ts`) ✅
  - [x] Buffered events with auto-flush (30s interval or 100 events) ✅
  - [x] 17 event types: user_registered, user_logged_in, analysis_started/completed/failed, subscription_created/cancelled, api_key_rotated, team_created/joined/left, password_reset_requested/completed, account_deleted, password_changed, email_verified, user_logged_out_all ✅
  - [x] Aggregate counters per month for dashboard metrics ✅
  - [x] Analytics wired into all routes: auth, analyze, billing, teams, me ✅
- [x] Client-side event tracking: `useAnalytics()` hook in UI, 13 event types, buffered (30s/50 max), wired into App.tsx ✅
  - [x] Events: plugin_opened, analysis_started/completed, issue_focused, annotation_created/cleared, report_exported, onboarding_completed ✅
  - [x] Properties: tier, categories, frameCount, score, issueCount, nodeId, hasApiKey ✅
- [x] Conversion tracking: GET /admin/funnel — total users, tier distribution, activation rate, free→trial, trial→paid, overall conversion ✅
- [x] Retention: GET /admin/retention — WAU timeline (4-12 weeks), current WAU, WAU rate ✅

---

## PHASE 6: Growth Features ✅ 99% DONE

### 6.1 Advanced Analysis

- [x] Multi-frame batch analysis: POST /analyze/batch — up to 5 frames, sequential, pro+ only, per-frame caching ✅
- [x] Comparative review: GET /reviews/:id/compare — score delta, issues delta, category deltas, trend (improved/declined/stable) ✅
- [x] Design system compliance: PUT /me/design-tokens (spacingScale, allowedFonts, maxColors, primaryColors, minBodyFontSize) → injected into AI system prompt ✅
- [x] Custom rules: customRules[] in design tokens — user-defined rules injected as DESIGN SYSTEM COMPLIANCE section ✅
- [x] Severity threshold: `severityThreshold` param (ALL/WARNING_UP/CRITICAL_ONLY) in analyze + PATCH /me/preferences ✅

### 6.2 Export & Reporting

- [x] Review history API: GET /reviews (paginated), GET /reviews/:id, DELETE /reviews/:id ✅
- [x] PDF/HTML report export: GET /reviews/:id/export?format=html — print-optimized HTML with score badges, category table, auto print-to-PDF ✅
- [x] Markdown export endpoint: GET /reviews/:id/export — text/markdown download or JSON response ✅
- [x] Jira/Linear integration: POST /reviews/:id/export-issues — generates formatted payloads (Jira ADF + priority/labels, Linear markdown + priority), ready for client-side API POST ✅
- [x] Slack notification: PUT /me/integrations/slack, fire-and-forget Block Kit message after analysis, score-based emoji ✅
- [x] Figma comment integration: POST /reviews/:id/figma-comments — generates structured comment data (text, severity emoji, nodeIds) for plugin to post as native Figma comments ✅
- [x] Review sharing: POST /reviews/:id/share (generate 32-char hex token), GET /reviews/shared/:token (no auth), DELETE /reviews/:id/share (revoke) ✅
- [x] Quota warnings: analyze response includes `warning` in quota field when usage >80% (consider upgrade) or >95% (avoid interruptions) ✅
- [x] Rate limit headers: both IETF standard (RateLimit-_) and legacy (X-RateLimit-_) headers on all rate-limited endpoints ✅
- [x] Webhook delivery logging: lastDelivery (success, statusCode, timestamp, error) tracked per webhook, updated after each dispatch ✅
- [x] Bulk CSV export: GET /reviews/export/csv — all reviews as CSV download with proper escaping (commas, quotes, newlines) ✅
- [x] Review tagging: POST /reviews/:id/tags (add, deduplicate, max 20), DELETE /reviews/:id/tags/:tag, filter by tag in GET /reviews ✅
- [x] Review pinning: POST /reviews/:id/pin, DELETE /reviews/:id/pin, filter by pinned=true in GET /reviews ✅
- [x] Usage history: GET /me/usage/history — monthly breakdown (review count, tokens, cost) for last 1-12 months ✅
- [x] Personal stats: GET /me/stats — avg/max/min score, total issues, trend (improving/declining/stable), top categories, recent scores timeline ✅

### 6.5 Compliance & Data Management

- [x] GDPR account deletion: DELETE /me/account — cascade delete (team leave/disband → reviews → usage → user), password confirmation required ✅
- [x] Password change: PATCH /me/password — current password verification, min 8 chars ✅
- [x] Account activity log: lastLoginAt + lastAnalysisAt fields, exposed in GET /me, updated fire-and-forget ✅
- [x] Profile update: PATCH /me/profile — displayName + email change with automatic re-verification ✅
- [x] Notification preferences: PATCH /me/notifications — emailOnAnalysisComplete, emailWeeklyDigest, emailSecurityAlerts ✅
- [x] Webhook test: POST /me/webhooks/:index/test — sends test payload, returns success/failure with status code ✅
- [x] Review archiving: POST /reviews/:id/archive, DELETE /reviews/:id/archive (unarchive), GET /reviews excludes archived by default ✅

### 6.3 Collaboration

- [x] Shared review history: GET /teams/me/reviews — paginated, enriched with member names ✅
- [x] "Accepted" / "Dismissed" statuses: PATCH /reviews/:id/issues/:issueIndex — open/accepted/dismissed per issue ✅
- [x] Design review workflow: PATCH /reviews/:id/status — lifecycle (draft → pending_review → approved/changes_requested), enforced transitions ✅
- [x] Review notes: POST/GET /reviews/:id/notes — free-text annotations per review (max 50, 2000 chars each) ✅
- [x] Team analytics: GET /teams/me/analytics — score timeline, category averages, member activity, trend detection (7-90 days) ✅

### 6.4 Platform Expansion

- [ ] Figma Dev Mode panel integration
- [ ] FigJam support
- [ ] VS Code extension (review mockups прямо в IDE)
- [x] CLI tool для CI/CD: `cli/analyze.ts` — screenshot analysis from terminal, threshold-based exit codes (pass/fail), text/JSON output, configurable via flags or env vars ✅

### 6.5 AI Improvements

- [x] Streaming responses: POST /analyze/stream — SSE с event: progress/delta/result/done/error, real-time AI output ✅
- [x] Industry-specific prompts: 6 industries (general, saas, ecommerce, mobile, fintech, healthcare), `industry` param in all analyze endpoints ✅
- [x] Content-hash caching: SHA-256 (scene graph + screenshot) → MongoDB с 7-day TTL, cache hit returns instant results ✅
- [x] Multi-language feedback: 9 languages (en, ru, es, de, fr, pt, ja, ko, zh), `language` param in all analyze endpoints ✅

---

## Приоритеты для Launch

### Must Have (блокируют запуск)

1. `.gitignore` + `.env.example`
2. Backend deployment (Railway/Fly.io)
3. Database (PostgreSQL) — замена in-memory
4. Figma plugin registration + submission
5. Lemon Squeezy billing (хотя бы Pro tier)
6. Landing page с pricing
7. CORS hardening
8. Basic tests (analyzers + API)

### Should Have (первые 2 недели после запуска)

1. Error tracking (Sentry)
2. Request logging + metrics
3. OnboardingScreen
4. React Error Boundary
5. Product Hunt launch
6. Демо-видео
7. Analytics (Mixpanel)

### Nice to Have (первый месяц)

1. Team accounts
2. PDF export
3. Multi-frame analysis
4. Custom rules
5. Dark mode polish
6. Keyboard navigation

---

## Timeline (ориентировочно)

```
Week 1-2:  Phase 2 (tests, security, .gitignore, README)
Week 3:    Phase 3.1-3.2 (deploy backend, database)
Week 4:    Phase 3.3 (Figma plugin submission)
Week 5-6:  Phase 4 (auth, Lemon Squeezy, dashboard)
Week 7:    Phase 5.1 (landing page)
Week 8:    Phase 5.2-5.3 (launch, beta program)
---------  🚀 PUBLIC LAUNCH
Week 9+:   Phase 6 (growth features by user demand)
```

---

## Метрики успеха

| Метрика                       | Target (3 мес.) | Target (6 мес.) |
| ----------------------------- | :-------------: | :-------------: |
| Installs (Figma Community)    |       500       |      3,000      |
| Weekly Active Users           |       100       |       500       |
| Free → Pro conversion         |       5%        |       8%        |
| MRR                           |      $500       |     $3,000      |
| NPS                           |       >40       |       >50       |
| Avg review score satisfaction |      4.0/5      |      4.3/5      |
| Churn (monthly)               |      <10%       |       <7%       |

---

## Текущая кодовая база

```
75+ исходных файлов
├── src/sandbox/    12 файлов  (Figma plugin core)
├── src/ui/         17 файлов  (React UI: 6 screens + components + API client + analytics hook)
├── src/shared/      5 файлов  (types, constants, utils)
├── backend/src/    30 файлов  (Express: auth, billing, teams, admin, reviews, analytics, email, openapi, cache, batch, streaming, preferences, slack, webhooks, design-tokens)
├── tests/          13 файлов  (387 tests, 100% pass)
├── cli/             1 файл    (CLI tool for CI/CD)
├── landing/         1 файл    (static landing page)
└── config           6 файлов  (vite, tsconfig, manifest, ci, railway, docker-compose)

Build output:
├── dist/sandbox/code.js     21 KB (7 KB gzip)
└── dist/ui/index.html      234 KB (71 KB gzip)
Backend: tsc --noEmit clean (0 errors), gzip enabled
```
