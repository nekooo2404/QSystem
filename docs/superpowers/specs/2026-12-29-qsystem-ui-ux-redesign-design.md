# QSystem UI/UX Redesign — Apple Warm Editorial & Liquid Glass Spec

- **Date:** 2026-12-29
- **Status:** Approved (Rounds 1 & 2)
- **Target Repo:** `QSystem` (`qsystem-packages/apps/web`)
- **Branch (Wave 1):** `feat/qsystem-apple-redesign-wave1`

## 1. Visual & Brand Direction
- **Identity:** Preserve QSystem's **Apple Warm Editorial** palette (`#F7F6F3` warm paper light / `#111110` warm carbon dark, ink-on-paper primary CTA) with QTS brand/logo anchored cleanly.
- **Ecosystem Accent:** Subtle **QTS Blue** (`#1D4ED8` light / `#3B82F6` dark) reserved strictly for focus rings, active indicators, and selection states to harmonize with QTS SSO (`8ad1d00`).
- **Liquid Glass Chrome Contract:**
  - `backdrop-filter: blur(20px) saturate(180%)` applied **only** to persistent chrome (`SideNav`, `TopNav`, `MobileBottomNav`, sticky headers, `Sheet` headers/backdrops).
  - **Never** applied to dense content cards, tables, or data rows.
  - Crisp `1px` hairline borders, opaque fallbacks under `@media (prefers-reduced-transparency: reduce), (prefers-contrast: more)` placed **after** theme tokens.
  - Zero-flash theme toggle via `.theme-switching` 1-frame transition guard.

## 2. Motion & iOS HIG Mobile Contract
- **Motion Library:** `motion` (`motion/react`) wrapped at root in `<MotionConfig reducedMotion="user">`.
- **Physics:**
  - Default spring: `{ type: 'spring', bounce: 0, duration: 0.35 }` (tabs, segmented pills via `layoutId`, popovers, drawers).
  - Gesture-released bottom sheets: `{ type: 'spring', bounce: 0.18, duration: 0.4 }`.
  - Tactile press feedback: `scale(0.97)`.
- **Mobile (`< 1024px`):**
  - Floating Liquid Glass 5-slot thumb-zone tab bar with `env(safe-area-inset-bottom)`.
  - Minimum `44×44px` touch targets, collapsing large title on scroll, swipe-down bottom sheets with grabber + `closedby="any"`, `0px` horizontal overflow at `375px` and `390px`.
- **CSS Naming Constraint:** Zero legacy `.qs-*` / `.qx-*` classes rendered inside `AppWorkspaceShell` (use `.qts-*` or StyleX).

## 3. Clean Architecture & DDD Structure (Incremental)
- `src/domain/*`: Pure TypeScript domain logic & value objects (zero React/DOM imports) — e.g., `navigation.ts`, `task-filters.ts`, `hrm-directory.ts`.
- `src/components/ui/*`: Reusable Apple HIG primitives (`Sheet`, `SegmentedControl`, `ActionMenu`, `ScopeBanner`, `StatusBadge`, `MotionProvider`).
- `src/features/<module>/*`: Thin feature slices consuming domain + UI primitives while keeping `@astryxdesign/core`, `@qsystem/contracts`, and `node scripts/architecture/check-architecture.mjs` green.

## 4. Phased Delivery Waves
- **Wave 1 (Current):** Design tokens + Liquid Glass chrome + Apple HIG primitives + `AppWorkspaceShell` & `MobileBottomNav` + `QTask` & `QHRM`.
- **Wave 2:** `QCRM`, `QSocial`, `QFlow`.
- **Wave 3:** `QSupply`, `QAsset`, `QFinance`, `Account`, `Setting`, `Notifications`, `Login`.

## 5. TDD & Verification Seams (Per Wave)
1. **Domain Seam (`src/domain/*.ts`):** Pure unit tests (Red -> Green).
2. **UI Shell & Component Seam (Vitest + Testing Library):** All 32 existing test files (`210/210` tests) remain green + new primitive/shell/feature behavior tests.
3. **Browser E2E & Visual Seam (Playwright):** Light/Dark × Desktop `1280×800` & Mobile `390×844` — 0 console errors, 0 HTTP 5xx, 0 horizontal overflow, real screenshots reviewed against the anti-UI-slop finish gate.
