# ---------------------------------------------------------------------------
# Stage 1 – Build
# ---------------------------------------------------------------------------
FROM node:20-alpine AS build

WORKDIR /app

# Copy backend package files
COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci

# Copy shared types (backend imports from ../src/shared/)
COPY src/shared/ ./src/shared/

# Copy backend source and tsconfig
COPY backend/tsconfig.json ./backend/
COPY backend/src/ ./backend/src/

# Build from backend directory (rootDir is ".." so it needs parent context)
RUN cd backend && npx tsc

# ---------------------------------------------------------------------------
# Stage 2 – Production
# ---------------------------------------------------------------------------
FROM node:20-alpine AS production

WORKDIR /app

ENV NODE_ENV=production

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

COPY --from=build /app/backend/dist ./dist

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3001/api/v1/health || exit 1

CMD ["node", "dist/backend/src/index.js"]
