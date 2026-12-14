# Consolidate Frontend HTTP Transport into a Deep Module

## Context

Frontend HTTP calls previously passed through a shallow `services/api.ts` module that returned raw Axios payloads, read `localStorage` directly, and triggered `window.location.href = '/admin/login'` on every HTTP `401`—including failed admin login attempts, which reloaded the page and erased the login error while leaving `last_token_verified` stale. Because `services/api.ts` did no envelope or error normalization, `captive-portal` and `router-fleet` duplicated drifting transport helpers (with `captive-portal` dropping `express-validator` `errors[0].msg`), while six admin views hand-unwrapped envelopes and swallowed backend and **Payment Gateway** errors.

## Decision

1. **Delete `services/api.ts` and confine Axios behind `modules/http/`**: All frontend HTTP requests flow through one deep HTTP transport module (`createHttpClient`, `HttpError`, and a default Axios adapter). No caller outside `modules/http/` imports Axios or inspects Axios error shapes.
2. **Injected auth & `401` seam**: The HTTP module accepts `getToken` and `onUnauthorized` adapters rather than reading `localStorage` or calling `window.location.href` directly. Admin login uses the unauthenticated path so wrong credentials return `HttpError` instead of firing `onUnauthorized`. The default browser `onUnauthorized` adapter clears all three auth keys (`auth_token`, `user`, `last_token_verified`) until a dedicated Admin Auth module plugs into the seam.
3. **Centralized envelope, pagination, and error normalization**: The HTTP module unwraps `{ success, data }` object/list envelopes, normalizes paginated responses into `{ items, pagination, totals? }`, supports raw `200` payloads (such as **Router Readiness** and health checks), and converts all backend failure shapes into `HttpError({ status, message, payload })` using the fallback chain `data.error` → `data.errors[0].msg` → `data.message` → non-HTML plain text → `Error.message` → caller fallback.
4. **Domain route ownership & pruning**: `captive-portal` and `router-fleet` transports depend directly on `HttpClient` and own their own route paths. Eight unused or broken methods (`publicAPI.login`, `publicAPI.fulfillPayment`, `adminAPI.updateProfile`, `adminAPI.testRouterConnection`, `adminAPI.getRouterStatus`, and `userAPI.*`) are deleted. A temporary `adminEndpoints` map holds the remaining admin and auth calls until those views are deepened.

## Consequences

- Deleting `services/api.ts` rewrites all frontend import paths and updates existing admin view tests to return unwrapped domain data rather than raw wire envelopes.
- Keeping Axios behind the transport adapter avoids immediate timeout/serialization regressions while making a future swap to `fetch` a single-file change.
- **Captive Portal** **User** phone login will be added behind `CaptivePortalTransport` with an isolated token adapter only when a customer login UI is built.

## Amendment (2026-12-14)

- **Single `RuntimeProvider` DI seam**: `src/runtime/index.ts` exports a `createRuntime({ transport, storage, clock })` factory provided once at the app root via `RuntimeProvider`. All admin views, **Captive Portal**, and `RoutersManagement` read their dependencies from `useRuntime()` rather than importing module-level singletons.
- **Keep lightweight CRUD admin views on `adminEndpoints`**: The six simple CRUD admin views (`DashboardOverview`, `PaymentsManagement`, `PlansManagement`, `SessionsManagement`, `UsersManagement`, `PlatformOperatorsManagement`) remain lightweight UI views consuming `adminEndpoints` through `RuntimeProvider` rather than being deepened into standalone framework-agnostic modules unless they grow genuine client-side state machines.
