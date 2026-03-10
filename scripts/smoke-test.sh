#!/usr/bin/env bash
# ------------------------------------------------------------------
# E2E Smoke Test
# Starts the backend, sends a real-shaped request to /api/v1/analyze,
# verifies the response, then shuts down.
#
# Usage:
#   VALID_API_KEYS="sk-smoke:pro" ANTHROPIC_API_KEY="..." ./scripts/smoke-test.sh
#
# For CI (without real Claude API), set MOCK=1 to skip the analyze test
# and only verify health + auth + validation.
# ------------------------------------------------------------------

set -euo pipefail

PORT="${PORT:-3099}"
API_KEY="${SMOKE_API_KEY:-sk-smoke}"
BASE_URL="http://localhost:${PORT}/api/v1"
BACKEND_PID=""

cleanup() {
  if [ -n "$BACKEND_PID" ]; then
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo "=== AI Design Reviewer — Smoke Test ==="
echo ""

# ---- Start backend ----
echo "[1/6] Starting backend on port $PORT..."
export PORT
export VALID_API_KEYS="${VALID_API_KEYS:-sk-smoke:pro}"
export NODE_ENV=test

cd "$(dirname "$0")/.."
npx tsx backend/src/index.ts &
BACKEND_PID=$!

# Wait for server to be ready
for i in $(seq 1 20); do
  if curl -sf "$BASE_URL/health" > /dev/null 2>&1; then
    break
  fi
  if [ "$i" -eq 20 ]; then
    echo "FAIL: Backend did not start within 10 seconds"
    exit 1
  fi
  sleep 0.5
done
echo "   Backend started (PID: $BACKEND_PID)"

# ---- Health check ----
echo "[2/6] Testing GET /health..."
HEALTH=$(curl -sf "$BASE_URL/health")
if echo "$HEALTH" | grep -q '"status":"ok"'; then
  echo "   PASS: Health check OK"
else
  echo "   FAIL: Unexpected health response: $HEALTH"
  exit 1
fi

# ---- Auth: missing key ----
echo "[3/6] Testing auth: missing API key..."
HTTP_CODE=$(curl -sf -o /dev/null -w "%{http_code}" \
  -X POST "$BASE_URL/analyze" \
  -H "Content-Type: application/json" \
  -d '{}' 2>/dev/null || echo "000")
if [ "$HTTP_CODE" = "401" ]; then
  echo "   PASS: Returns 401 without API key"
else
  echo "   FAIL: Expected 401, got $HTTP_CODE"
  exit 1
fi

# ---- Auth: invalid key ----
echo "[4/6] Testing auth: invalid API key..."
HTTP_CODE=$(curl -sf -o /dev/null -w "%{http_code}" \
  -X POST "$BASE_URL/analyze" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: totally-wrong-key" \
  -d '{}' 2>/dev/null || echo "000")
if [ "$HTTP_CODE" = "401" ]; then
  echo "   PASS: Returns 401 with invalid key"
else
  echo "   FAIL: Expected 401, got $HTTP_CODE"
  exit 1
fi

# ---- Validation: missing fields ----
echo "[5/6] Testing validation: missing sceneGraph..."
RESPONSE=$(curl -sf -w "\n%{http_code}" \
  -X POST "$BASE_URL/analyze" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $API_KEY" \
  -d '{"screenshot": "aGVsbG8="}' 2>/dev/null || echo -e "\n000")
HTTP_CODE=$(echo "$RESPONSE" | tail -1)
BODY=$(echo "$RESPONSE" | head -n -1)
if [ "$HTTP_CODE" = "400" ]; then
  echo "   PASS: Returns 400 for missing sceneGraph"
else
  echo "   FAIL: Expected 400, got $HTTP_CODE — $BODY"
  exit 1
fi

# ---- Full analysis (only if ANTHROPIC_API_KEY is set and MOCK!=1) ----
if [ "${MOCK:-0}" = "1" ] || [ -z "${ANTHROPIC_API_KEY:-}" ]; then
  echo "[6/6] Skipping full analysis test (MOCK=1 or no ANTHROPIC_API_KEY)"
  echo "   INFO: Set ANTHROPIC_API_KEY and unset MOCK to run full analysis"
else
  echo "[6/6] Testing full analysis with real Claude API..."
  PAYLOAD='{
    "sceneGraph": {
      "root": {"id":"1:2","name":"TestFrame","type":"FRAME","visible":true,"locked":false,"bounds":{"x":0,"y":0,"width":800,"height":600},"children":[]},
      "metadata": {"totalNodes":1,"maxDepth":0,"pageSize":{"width":800,"height":600},"colorInventory":[],"typographyInventory":[],"spacingInventory":[],"componentInventory":[]}
    },
    "screenshot": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "categories": ["SPACING","ALIGNMENT"]
  }'

  RESPONSE=$(curl -sf -w "\n%{http_code}" \
    -X POST "$BASE_URL/analyze" \
    -H "Content-Type: application/json" \
    -H "X-Api-Key: $API_KEY" \
    -d "$PAYLOAD" --max-time 60 2>/dev/null || echo -e "\n000")
  HTTP_CODE=$(echo "$RESPONSE" | tail -1)
  BODY=$(echo "$RESPONSE" | head -n -1)

  if [ "$HTTP_CODE" = "200" ]; then
    if echo "$BODY" | grep -q '"overallScore"'; then
      SCORE=$(echo "$BODY" | grep -o '"overallScore":[0-9]*' | head -1 | cut -d: -f2)
      echo "   PASS: Full analysis succeeded (score: $SCORE)"
    else
      echo "   FAIL: Response missing overallScore: $BODY"
      exit 1
    fi
  else
    echo "   FAIL: Expected 200, got $HTTP_CODE"
    echo "   Body: $BODY"
    exit 1
  fi
fi

echo ""
echo "=== All smoke tests passed! ==="
