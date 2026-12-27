# Core Workflow Test Matrix

Last reviewed: 2026-06-08

This matrix documents the minimum regression coverage expected for the apps
that carry customer, shop, kitchen, platform-management, and onboarding
workflows. E2E tests are necessary for browser/runtime issues, but they are not
sufficient by themselves. API contracts, auth boundaries, CORS, persistence, and
response envelope drift must also be locked by faster integration or unit tests.
The real browser workflow suite is run through `test:e2e:integration`.

## Current Coverage

| Module | Smoke | Unit / Component | Real Integration | Real Browser Workflow | Current Risk |
| --- | --- | --- | --- | --- | --- |
| `customer-app` | `tests/e2e/smoke/smoke.spec.ts` | stores, API clients, views, i18n | `apps/customer-app/src/__tests__/integration/customer-app.real.integration.test.ts` | `tests/e2e/integration/real-workflows.spec.ts` covers menu load, UI cart add/increase/decrease/remove/re-add, notes, checkout payload submission, multi-vendor market checkout submission/tracking, service booking create/verify/cancel, and guest order tracking against a real API | Low-medium: market checkout payment/voucher/recovery branches still need browser workflow coverage |
| `admin-dashboard` | owner smoke specs under `tests/e2e/smoke` | services, stores, owner/menu/POS/settings views | `apps/admin-dashboard/src/__tests__/integration/admin-dashboard.real.integration.test.ts` | `tests/e2e/integration/real-workflows.spec.ts` includes owner order-list visibility, browser-triggered order status update, browser-created/updated menu item cleanup, and browser-created/updated/deleted category cleanup against the real API when `WORKFLOW_ADMIN_URL` and owner credentials are set | Low-medium: broader menu bulk actions still need real browser + real API workflow coverage |
| `kitchen-display` | `tests/e2e/smoke/kitchen-display.spec.ts` verifies kitchen HTML liveness and, when credentials are configured, chef login plus kitchen queue API access. This credentialed layer is optional and gated on local credential availability. | order stores, order card, settings, service-worker helpers | `apps/kitchen-display/src/__tests__/integration/kitchen-display.real.integration.test.ts` covers module-gated kitchen API access, role/restaurant boundaries, confirmed-order queue visibility, and item status persistence from pending to preparing to ready | `tests/e2e/kitchen-display/kitchen-display.spec.ts` covers browser chef dashboard routing and visible item transitions; `tests/e2e/integration/real-workflows.spec.ts` includes confirmed-order queue visibility, browser-triggered item transition to preparing, SSE EventSource construction, new-order audio playback request via browser audio stub, offline banner behavior, offline queued action replay after reconnect, and audio toggle persistence when `WORKFLOW_KITCHEN_URL` and chef credentials are set | Low-medium: true cross-worker realtime broadcast binding still needs integration coverage |
| `onboarding-app` | none dedicated | API location, onboarding store, i18n | `apps/management-api/src/__tests__/integration/onboarding-workflow.real.integration.test.ts` covers onboarding public API flow | `tests/e2e/integration/real-workflows.spec.ts` includes application form submission; Cloudflare verification/completion is legacy-only and no longer part of the active onboarding flow | Medium-low: admin approval activation remains covered by management-api integration tests, while browser E2E coverage is application submission only |

## What Was Added From The E2E Finding

- `tests/e2e/integration/real-workflows.spec.ts`: true customer browser
  workflow against a real API, including menu rendering and guest order
  tracking. The suite now also includes customer UI cart
  add/increase/decrease/remove/re-add, notes, checkout request payload
  verification, multi-vendor market checkout submission/tracking, and service
  booking create/verify/cancel,
  admin-dashboard order list/status update, menu item create/update, and
  menu category create/update/delete,
  kitchen-display confirmed queue visibility/item transition plus
  SSE/offline queued replay/audio playback browser runtime checks,
  onboarding-app application form submission. The previous Cloudflare
  verify/complete browser flow is retained only as historical context and is no
  longer part of the active product flow.
- `apps/api/src/middleware/cors.test.ts`: locks the custom request headers
  used by the customer frontend during browser preflight.
- `apps/api/src/middleware/analytics.test.ts`: prevents local workflow runs
  from failing or logging noisy Analytics Engine binding errors.
- `apps/management-api/src/__tests__/integration/onboarding-workflow.real.integration.test.ts`:
  locks the onboarding-app to management-api public contract for subdomain
  checks, application creation, application retrieval, and validation errors.

## Required Next Workflow Tests

1. Admin owner workflow:
   broader menu bulk actions against the real API.
2. Kitchen workflow:
   true realtime worker binding broadcast.
3. Platform tenants and region policy pages (admin-dashboard):
   real browser workflow against the management API.
4. Onboarding browser workflow:
   keep a credentialed environment running the Cloudflare verification and
   completion browser path; add negative verification and retry paths.
5. Realtime integration:
   run API plus realtime worker bindings together so order broadcasts do not
   degrade to local binding warnings during full workflow tests.

## Test Placement Rule

- Use unit tests for pure transformation, validation, stores, and rendering
  branches.
- Use real integration tests for API route contracts, auth/role boundaries,
  database persistence, CORS, and response envelopes.
- Use real browser workflow tests only for critical user journeys and runtime
  behavior that unit/integration tests cannot prove: routing, browser CORS,
  local/session storage, service workers, realtime/SSE, and visible UI state.
