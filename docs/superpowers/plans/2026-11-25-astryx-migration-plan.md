# QSystem Astryx Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate QSystem's entire web frontend (`apps/web`) — all components, page templates, and themes across 12 routes and 4 modules — onto Meta's **Astryx Design System** (`@astryxdesign/core` + `@stylexjs/stylex`) with a custom compiled **`qsystem`** brand theme and full StyleX compiler support, retiring `packages/ui` and all legacy `.qs-*`/`.qx-*` CSS completely.

**Architecture:** Single-branch incremental cutover (`Phases 0 → 5`) inside `qsystem-packages/apps/web`. Phase 0 upgrades React to `19`, wires `@stylexswc/nextjs-plugin` (keeping SWC + `next/font`) and `@stylexjs/unplugin` (`stylex.vite()` for Vitest), establishes a dedicated `layers.css` cascade-layer order (`@layer reset, legacy, astryx-base, astryx-theme, app, utilities`), builds the static SSR-safe `qsystem` theme extending `@astryxdesign/theme-stone` with QTS Sapphire-Navy (`['#2C568F', '#618DC9']`) palette + Vietnamese typography (`Be Vietnam Pro` / `IBM Plex Sans` / `IBM Plex Mono` including weight `700`), wraps the app in `<Theme>` + `<InternationalizationProvider locale="vi-VN">`, and builds thin Astryx+StyleX app composites in `src/components/ui/`. Phases 1–4 migrate the persistent shell, `/login`, QTask, QHRM, QCRM, QSocial, `/files`, `/notifications`, `/account`, and error/loading boundaries while preserving 100% of existing URLs, query params, API contracts, and business logic. Phase 5 deletes `packages/ui`, removes `layer(legacy)`, updates CI/Dockerfile/`DESIGN.md`, and migrates all Vitest and Playwright E2E assertions to ARIA roles and Astryx tokens.

**Tech Stack:** Next.js `15.5.29` (App Router, `next/font/google`), React `19`, TypeScript `5.9`, `@astryxdesign/core@0.7.17`, `@astryxdesign/cli@0.7.17`, `@astryxdesign/theme-stone@0.7.17`, `@astryxdesign/theme-neutral@0.7.17`, `@stylexjs/stylex@0.19.2`, `@stylexswc/nextjs-plugin@0.20.1`, `@stylexjs/unplugin@0.19.2`, Vitest `2.1.9`, Testing Library, Playwright `1.65`, `pnpm@10.0.0`.

**Spec:** [2026-11-25-astryx-migration-design.md](file:///d:/Projects/QSystem/docs/superpowers/specs/2026-11-25-astryx-migration-design.md)

## Global Constraints

- **React 19 & Exact Astryx Release Alignment:** `react >= 19.0.0`, `react-dom >= 19.0.0`; all `@astryxdesign/*` packages (`core`, `cli`, `theme-stone`, `theme-neutral`) MUST stay pinned to the exact same release (`0.7.17`). Configure `minimumReleaseAgeExclude: ['@astryxdesign/*']` in `qsystem-packages/pnpm-workspace.yaml` if pnpm release age checks apply.
- **No `.babelrc`:** Never introduce Babel config into `apps/web` (disables SWC and breaks `next/font/google`). Use `@stylexswc/nextjs-plugin` for Next.js and `@stylexjs/unplugin` (`stylex.vite()`) for Vitest. Never point StyleX compilers at `node_modules/@astryxdesign`.
- **Cascade Layer Order File:** `apps/web/src/app/layers.css` MUST be imported FIRST in `apps/web/src/app/layout.tsx` (before `globals.css`, theme CSS, or any component import) so Next.js CSS hoisting never places `@import` above `@layer`.
- **Built Theme Only in SSR:** Compile `apps/web/src/themes/qsystem.ts` via `npx @astryxdesign/cli theme build` so `__built: true` + `qsystem.css` prevent hydration flash. Use Astryx's palette/color scale API for `['#2C568F', '#618DC9']` rather than hand-writing `--color-accent` alone.
- **Confirmed Product Decisions:** Default color mode when unset is `'dark'`; color mode (`Sáng` / `Tối` / `Theo hệ thống`) and theme preset (`QSystem` / `Stone` / `Neutral`) selectors live in `/account` ONLY (no theme toggle button in `TopNav`); Astryx supersedes `DESIGN.md` (add font weight `700` to `next/font/google` in `layout.tsx`, use Astryx elevation & surfaces).
- **Zero Business/Route Regressions:** Preserve 100% of routes (`/` = `QTaskWorkspace` & `/?muc=tong-quan` = `QTaskOverview`, `/tasks` = `MyTasksView`), query params (`?muc=`, `?view=`, `?tab=`, `?them-nhan-su=1`), RBAC (`DIRECTOR`/`MANAGER`/`EMPLOYEE`), API adapters/cache, CSP nonce in `middleware.ts` + `layout.tsx`, and pre-existing dirty files outside UI scope (`.gitignore`, root `package.json`/`package-lock.json`, `apps/web/scripts/`, `screenshots/`, and `QhrmDirectory.tsx` API/data logic).
- **Vietnamese Copy & IME Safety:** All UI strings (including Astryx built-in controls via `<InternationalizationProvider locale="vi-VN">`) MUST be in natural Vietnamese. Every custom `Enter` handler MUST guard `event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229`.
- **CLI-First Component Accuracy:** Before editing any screen, run `npm run astryx -- component <Name>` (and `template <id> --skeleton` where helpful) inside `apps/web` to verify exact subpath imports (`@astryxdesign/core/<Component>`) and prop names.

## Review Focus

1. **CSS Cascade Layer Hoisting Zeroes Astryx Padding:** An unlayered reset or Next.js hoisting `@import` above `@layer` silently strips Astryx component padding with zero errors → pinned by Foundation Smoke Test in **Task 1** (`test/astryx-foundation.spec.tsx` + live computed-style check verifying non-zero button padding and Astryx layer ordering).
2. **Dual-React 18/19 Runtime & Type Mismatch During Rollout:** `packages/ui/package.json` currently lists `react@^18.3.1` in `dependencies`; upgrading only `apps/web` breaks hooks and JSX types → pinned by aligning `packages/ui` to React 19 `peerDependencies` and verifying `tsc --noEmit` + Vitest in **Task 1**, then verifying complete removal in **Task 9**.
3. **SSR Hydration Flash, Stale `data-theme`, and Cross-Tab Desync:** Stored `'light'` or `'system'` theme and theme preset (`qsystem`/`stone`/`neutral`) must beat SSR default `'dark'`, survive a simulated hydration attribute overwrite, update `<meta name="color-scheme">`, and stay synchronized across tabs via `storage` events → pinned by **Task 2** (`test/theme.spec.tsx`).
4. **Missing jsdom Web Platform APIs (`<dialog>.showModal`, Popover API, `ResizeObserver`):** Astryx modals, drawers, popovers, command palettes, and overflow menus throw in Vitest if jsdom lacks shims → pinned by `test/setup.ts` shims + component interaction tests in **Task 1**, **Task 2**, and **Task 3**.
5. **Vietnamese IME Enter Submission & Leaked English Astryx Strings:** Confirming Vietnamese diacritics with `Enter` (`isComposing` / `keyCode === 229`) must not submit `CommandPalette` or `QSocial` inputs, and built-in Astryx aria labels/controls must render Vietnamese via `InternationalizationProvider` → pinned by **Task 2**, **Task 3**, and **Task 7**.

---

## File Structure Overview

- **Toolchain & Config:**
  - Modify: `qsystem-packages/pnpm-workspace.yaml`, `qsystem-packages/apps/web/package.json`, `qsystem-packages/apps/web/next.config.mjs`, `qsystem-packages/apps/web/vitest.config.ts`, `qsystem-packages/apps/web/test/setup.ts`, `qsystem-packages/apps/web/Dockerfile`, `.github/workflows/ci.yml`, `DESIGN.md`
  - Temporary Modify (Task 1) → Delete (Task 9): `qsystem-packages/packages/ui/**`
  - Generated by Astryx CLI: `qsystem-packages/apps/web/src/astryx-themes.ts`, `AGENTS.md` / Astryx agent docs
- **Theme, Layers & i18n:**
  - Create: `qsystem-packages/apps/web/src/app/layers.css`, `qsystem-packages/apps/web/src/themes/qsystem.ts`, `qsystem-packages/apps/web/src/themes/qsystem.{js,css,d.ts}` (built output), `qsystem-packages/apps/web/src/lib/astryx-vi.ts`
  - Modify: `qsystem-packages/apps/web/src/app/globals.css`, `qsystem-packages/apps/web/src/app/layout.tsx`, `qsystem-packages/apps/web/src/lib/theme.tsx`
- **Shared Astryx+StyleX App Primitives (`apps/web/src/components/ui/`):**
  - Create: `index.ts`, `ToastHost.tsx`, `PageState.tsx`, `PageHeader.tsx`, `KpiGrid.tsx`, `ConfirmDialog.tsx`, `DetailDrawer.tsx`
  - Modify: `qsystem-packages/apps/web/src/components/ToastHost.tsx` (re-export from `./ui/ToastHost`)
- **Shell & Routes (StyleX `*.styles.ts` alongside migrated views; delete all 10 legacy `.css` files):**
  - Shell & Auth: `components/shell/{AppWorkspaceShell,AppLauncher,SessionGuard}.tsx`, `components/search/GlobalCommandHost.tsx`, `app/login/page.tsx` (delete `shell.css`, `palette.css`, `login.css`)
  - QTask: `components/qtask/{QTaskWorkspace,QTaskOverview,MyTasksView,TaskDetailContent,CreateTaskModal,ProjectsView,QTaskCalendarView,QTaskAnalyticsView}.tsx` (delete `qtask.css`)
  - QHRM: `components/qhrm/{QhrmOverview,QhrmDirectory,QhrmAttendance,QhrmLeave,CreateUserModal,CreateLeaveModal}.tsx`, `app/(workspace)/org/page.tsx` (delete `qhrm.css`)
  - QCRM: `components/qcrm/{CrmOverviewView,CrmCustomersView,CrmContactsView,CrmOpportunitiesView,CrmReportsView,CrmCustomers,CrmRowMenu}.tsx`, `app/(workspace)/crm/page.tsx` (delete `qcrm.css`)
  - QSocial: `components/qsocial/QSocialWorkspace.tsx`, `app/(workspace)/social/page.tsx` (delete `qsocial.css`)
  - Utility & Boundaries: `app/(workspace)/{files,notifications,account}/page.tsx`, `app/(workspace)/{loading,PageHeading}.tsx`, `app/{error,global-error,not-found}.tsx` (delete `files.css`, `notifications.css`, `account.css`)
- **Tests & E2E:**
  - Create: `apps/web/test/astryx-foundation.spec.tsx`, `apps/web/test/ui-primitives.spec.tsx`
  - Modify: `apps/web/test/{theme,app-shell,command-palette,login-page,qtask,qhrm,qcrm,qsocial,files-page,notifications,account-page,route-boundaries}.spec.tsx`, `apps/web/e2e/{console-ui,ux-refinement,redesign-e2e,diagnose-overflow}.spec.ts`, `apps/web/e2e/helpers/ui-actions.ts`

---

### Task 1: React 19 Upgrade, Astryx + StyleX Toolchain, Cascade Layers & Foundation Smoke Test

**Files:**
- Modify: `qsystem-packages/pnpm-workspace.yaml`
- Modify: `qsystem-packages/packages/ui/package.json` (temporary React 19 alignment until Task 9 deletion)
- Modify: `qsystem-packages/apps/web/package.json`
- Modify: `qsystem-packages/apps/web/next.config.mjs`
- Modify: `qsystem-packages/apps/web/vitest.config.ts`
- Modify: `qsystem-packages/apps/web/test/setup.ts`
- Create: `qsystem-packages/apps/web/src/app/layers.css`
- Modify: `qsystem-packages/apps/web/src/app/globals.css`
- Modify: `qsystem-packages/apps/web/src/app/layout.tsx`
- Generated: `qsystem-packages/apps/web/src/astryx-themes.ts`
- Test: `qsystem-packages/apps/web/test/astryx-foundation.spec.tsx`

**Interfaces:**
- Consumes: none (Phase 0 bootstrap).
- Produces:
  - `apps/web/package.json` scripts: `astryx` (invokes installed `@astryxdesign/cli` binary), `theme:build` (compiles `src/themes/qsystem.ts`).
  - `apps/web/src/app/layers.css`: `@layer reset, legacy, astryx-base, astryx-theme, app, utilities;`
  - `apps/web/src/astryx-themes.ts`: CLI-generated `{ themes, defaultThemeSlug, themeModes }` exporting `stone` and `neutral`.
  - Working `stylex.create()` compilation in both Next.js (`@stylexswc/nextjs-plugin`) and Vitest (`@stylexjs/unplugin` `stylex.vite()`).
  - Global jsdom shims in `apps/web/test/setup.ts` for `HTMLDialogElement.prototype.showModal`/`close`, Popover API (`showPopover`/`hidePopover`/`togglePopover`), `ResizeObserver`, `window.matchMedia`, and `Element.prototype.scrollIntoView`.

- [ ] **Step 1: Upgrade React 19 and install Astryx + StyleX packages in `qsystem-packages`**
  - Update `qsystem-packages/pnpm-workspace.yaml` to add `minimumReleaseAgeExclude: ['@astryxdesign/*']` if supported by pnpm 10, and keep existing `packages` and `allowBuilds`.
  - Temporarily change `react` and `react-dom` in `qsystem-packages/packages/ui/package.json` from `dependencies` (`^18.3.1`) to `peerDependencies` (`>=18.3.1 || >=19.0.0`) and devDependencies `@types/react@^19`, `@types/react-dom@^19` so `pnpm` installs a single React 19 instance across the workspace while `packages/ui` still exists during Tasks 2–8.
  - Update `qsystem-packages/apps/web/package.json`:
    - Dependencies: `react: "^19.0.0"`, `react-dom: "^19.0.0"`, `@astryxdesign/core: "0.7.17"`, `@astryxdesign/theme-stone: "0.7.17"`, `@astryxdesign/theme-neutral: "0.7.17"`, `@stylexjs/stylex: "^0.19.2"`.
    - DevDependencies: `@astryxdesign/cli: "0.7.17"`, `@stylexswc/nextjs-plugin: "^0.20.1"`, `@stylexjs/unplugin: "^0.19.2"`, `@types/react: "^19.0.0"`, `@types/react-dom: "^19.0.0"`, `@testing-library/react: "^16.3.0"`.
    - Scripts: add `"astryx"` pointing to the installed CLI binary (`node ../../node_modules/@astryxdesign/cli/clients/cli/bin/astryx.mjs` — verify exact path after install) and `"theme:build": "npm run astryx -- theme build ./src/themes/qsystem.ts"`.
  - Run `Set-Location d:\Projects\QSystem\qsystem-packages; pnpm install` (verify single React 19 resolution and exit code `0`).

- [ ] **Step 2: Initialize Astryx CLI docs and add `stone` + `neutral` base themes**
  - Run in `d:\Projects\QSystem\qsystem-packages\apps\web`:
    - `npx.cmd @astryxdesign/cli init --all`
    - `npx.cmd @astryxdesign/cli theme add stone`
    - `npx.cmd @astryxdesign/cli theme add neutral`
  - Read the generated `src/astryx-themes.ts` and Astryx agent docs to verify exact exports and conventions.

- [ ] **Step 3: Configure StyleX compilers in `next.config.mjs` and `vitest.config.ts` + jsdom shims in `test/setup.ts`**
  - Wrap `nextConfig` in `qsystem-packages/apps/web/next.config.mjs` with `stylexPlugin` from `@stylexswc/nextjs-plugin` (`rsOptions: { aliases: { '@/*': ['./src/*'] }, unstable_moduleResolution: { type: 'commonJS' } }`), keep `experimental.optimizePackageImports: ['@astryxdesign/core', '@qsystem/ui', 'lucide-react']`, keep all security headers and `/api` rewrites intact.
  - Add `stylex.vite({ useCSSLayers: true })` (from `@stylexjs/unplugin`, excluding `node_modules/@astryxdesign`) to `qsystem-packages/apps/web/vitest.config.ts`.
  - Add idempotent jsdom shims in `qsystem-packages/apps/web/test/setup.ts` for `HTMLDialogElement.prototype.showModal`/`close`, `HTMLElement.prototype.showPopover`/`hidePopover`/`togglePopover`, `ResizeObserver`, `window.matchMedia`, and `Element.prototype.scrollIntoView`.

- [ ] **Step 4: Wire `layers.css`, layered `globals.css`, and weight `700` fonts in `layout.tsx`**
  - Create `qsystem-packages/apps/web/src/app/layers.css` containing ONLY `@layer reset, legacy, astryx-base, astryx-theme, app, utilities;`.
  - Update `qsystem-packages/apps/web/src/app/layout.tsx`:
    - Place `import './layers.css';` as the VERY FIRST import before `import './globals.css';`.
    - Add `'700'` to `weight` arrays of `IBM_Plex_Sans`, `Be_Vietnam_Pro`, and `IBM_Plex_Mono` (`weight: ['400', '500', '600', '700']`).
  - Update `qsystem-packages/apps/web/src/app/globals.css`:
    - Load `@import '@astryxdesign/core/reset.css';`, `@import '@astryxdesign/core/astryx.css';`, and temporarily `@import '@qsystem/ui/styles.css' layer(legacy);` (so unmigrated screens stay styled during Tasks 2–8 without overriding `astryx-base`).
    - Move all remaining global rules (scrollbar rules, font variables, tabular-nums, skip-link) inside `@layer app { ... }`, with zero unlayered `*` resets.

- [ ] **Step 5: Write the failing Foundation Smoke Test (`test/astryx-foundation.spec.tsx`)**
  - Create `qsystem-packages/apps/web/test/astryx-foundation.spec.tsx` testing:
    1. Importing `Button`, `Card`, `TextInput`, `Table`, `VStack` from `@astryxdesign/core/*` and applying a `stylex.create()` `xstyle` override renders without throwing `Unexpected 'stylex.create' call at runtime`.
    2. `src/app/layers.css` declares `@layer reset, legacy, astryx-base, astryx-theme, app, utilities;` and `src/app/layout.tsx` imports `./layers.css` before `./globals.css`.
    3. `src/app/globals.css` contains no unlayered universal reset and imports `@astryxdesign/core/reset.css` and `@astryxdesign/core/astryx.css`.

- [ ] **Step 6: Verify Foundation Smoke Test, Typecheck, and Next.js Dev/Build**
  - Run `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm test -- test/astryx-foundation.spec.tsx; pnpm typecheck; pnpm build`.
  - Expected: Vitest PASS, `tsc --noEmit` exit `0`, `next build` exit `0`.
  - Verify `next dev --turbopack` starts cleanly with `@stylexswc/nextjs-plugin` (if Next 15.5 + Turbopack hits a StyleX loader incompatibility on Windows, update `package.json#scripts.dev` to `next dev --port 3000` per spec Section 4.3). Also verify in browser/runtime that a rendered Astryx `Button` has non-zero computed `paddingInline`.

- [ ] **Step 7: Commit**
  - `git add qsystem-packages/pnpm-workspace.yaml qsystem-packages/pnpm-lock.yaml qsystem-packages/packages/ui/package.json qsystem-packages/apps/web/`
  - `git commit -m "chore(web): upgrade React 19 and set up Astryx + StyleX foundation"`

---

### Task 2: Brand Theme `qsystem` (`defineTheme` + Built CSS), Vietnamese i18n & Shared `components/ui/` Primitives

**Files:**
- Create: `qsystem-packages/apps/web/src/themes/qsystem.ts`
- Generated: `qsystem-packages/apps/web/src/themes/qsystem.js`, `qsystem.css`, `qsystem.d.ts`
- Create: `qsystem-packages/apps/web/src/lib/astryx-vi.ts`
- Modify: `qsystem-packages/apps/web/src/lib/theme.tsx`
- Modify: `qsystem-packages/apps/web/src/app/layout.tsx`
- Create: `qsystem-packages/apps/web/src/components/ui/index.ts`
- Create: `qsystem-packages/apps/web/src/components/ui/ToastHost.tsx`
- Create: `qsystem-packages/apps/web/src/components/ui/PageState.tsx`
- Create: `qsystem-packages/apps/web/src/components/ui/PageHeader.tsx`
- Create: `qsystem-packages/apps/web/src/components/ui/KpiGrid.tsx`
- Create: `qsystem-packages/apps/web/src/components/ui/ConfirmDialog.tsx`
- Create: `qsystem-packages/apps/web/src/components/ui/DetailDrawer.tsx`
- Modify: `qsystem-packages/apps/web/src/components/ToastHost.tsx`
- Modify/Test: `qsystem-packages/apps/web/test/theme.spec.tsx`
- Create/Test: `qsystem-packages/apps/web/test/ui-primitives.spec.tsx`

**Interfaces:**
- Consumes: `src/astryx-themes.ts` (`themes`, `stoneTheme`, `neutralTheme`), `@astryxdesign/core/theme` (`defineTheme`, `Theme`), `@astryxdesign/core/palette` (`themePalette`), `@astryxdesign/core/i18n` (`InternationalizationProvider`).
- Produces:
  - `src/themes/qsystem.js` + `src/themes/qsystem.css`: built `qsystemTheme` (`__built: true`).
  - `src/lib/theme.tsx`:
    - `export type ThemeMode = 'dark' | 'light';` (keep `export type Theme = ThemeMode;` alias for compatibility)
    - `export type ThemePreference = ThemeMode | 'system';`
    - `export type ThemePresetSlug = 'qsystem' | 'stone' | 'neutral';`
    - `export const THEME_STORAGE_KEY = 'qsystem-theme';`
    - `export const THEME_PRESET_STORAGE_KEY = 'qsystem-theme-preset';`
    - `useTheme()` / `useOptionalTheme()` returning `{ theme, preference, preset, setTheme, setPreference, setPreset, resetToSystem, toggle }`.
    - `ThemeProvider` wrapping Astryx `<Theme theme={activeTheme} mode={preference}>` and `<InternationalizationProvider locale="vi-VN" messages={{ 'vi-VN': viMessages }}>`.
  - `src/components/ui/index.ts`:
    - `ToastRegion`, `toast` (`toast.success`, `toast.error`, `toast.info`, `toast.warning`, `dismissToast`)
    - `PageState` (`state: 'loading' | 'empty' | 'error' | 'ready'`, `rows?`, `emptyTitle?`, `emptyDescription?`, `emptyAction?`, `errorTitle?`, `errorDescription?`, `onRetry?`, `children?`)
    - `PageHeader` (`title`, `subtitle?`, `breadcrumbs?`, `actions?`, `badge?`)
    - `KpiGrid` / `KpiCard` (`items: Array<{ label, value, note?, delta?, tone? }>`, `columns?`, `ariaLabel?`)
    - `ConfirmDialog` (`open`, `onOpenChange`, `title`, `description`, `confirmLabel`, `cancelLabel?`, `destructive?`, `loading?`, `onConfirm`)
    - `DetailDrawer` (`open`, `onOpenChange`, `title`, `subtitle?`, `headerActions?`, `footer?`, `children`, `desktopBreakpointPx?: number` default `1280` — renders inline `role="region"` 390px split-pane at `>= 1280px` and Astryx modal `Drawer` `role="dialog"` below `1280px`).

- [ ] **Step 1: Write failing tests for upgraded `ThemeProvider` and shared Astryx UI primitives**
  - Extend `qsystem-packages/apps/web/test/theme.spec.tsx` to assert:
    - Default `preference === 'dark'`, `theme === 'dark'`, `preset === 'qsystem'`.
    - Stored `'light'` survives a simulated SSR `data-theme="dark"` overwrite on rerender (existing regression test preserved).
    - `setPreference('system')` syncs `<meta name="color-scheme" content="light dark">` and responds to `matchMedia` change; cross-tab `storage` events update both `qsystem-theme` and `qsystem-theme-preset`.
    - `setPreset('stone')` and `setPreset('neutral')` persist under `qsystem-theme-preset` and switch the active Astryx `<Theme>` wrapper.
    - Vietnamese i18n context renders Vietnamese labels for built-in Astryx strings.
  - Create `qsystem-packages/apps/web/test/ui-primitives.spec.tsx` asserting:
    - `ToastRegion` + `toast.success('Đã lưu thay đổi')` displays an accessible notification and supports `dismissToast`.
    - `PageState` renders loading skeletons (`role="status"` + `aria-busy="true"`), error alert (`role="alert"` + `Thử lại`), and empty state.
    - `ConfirmDialog` renders Vietnamese confirmation/cancel buttons and triggers `onConfirm`.
    - `DetailDrawer` renders inline `role="region"` when viewport `>= 1280px` and modal `role="dialog"` when viewport `< 1280px`, closing on `Escape`.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm test -- test/theme.spec.tsx test/ui-primitives.spec.tsx`
  - Expected: FAIL (`preset` / `ui-primitives` not implemented yet).

- [ ] **Step 3: Author and build the `qsystem` brand theme**
  - Inspect `@astryxdesign/theme-stone` and `npx.cmd @astryxdesign/cli docs author-a-theme palette` to confirm exact `themePalette` / `defineTheme` options in `0.7.17`.
  - Create `qsystem-packages/apps/web/src/themes/qsystem.ts` extending `stoneTheme` with:
    - QTS Sapphire-Navy accent scale `['#2C568F', '#618DC9']` via Astryx palette/color API (auto-generating `--color-on-accent` contrast and harmonious semantic status tokens).
    - Vietnamese typography stack: heading `var(--qs-font-display), "Be Vietnam Pro", system-ui, sans-serif`, body `var(--qs-font-sans), "IBM Plex Sans", system-ui, sans-serif`, code `var(--qs-font-mono), "IBM Plex Mono", ui-monospace, monospace`.
    - Refined radius (`base: 4`), crisp enterprise motion, and subtle `components` polish.
  - Run `npm run theme:build` inside `apps/web` to emit `src/themes/qsystem.js`, `src/themes/qsystem.css`, and `src/themes/qsystem.d.ts`.

- [ ] **Step 4: Build Vietnamese Astryx catalog (`src/lib/astryx-vi.ts`) and wire `ThemeProvider`**
  - Inspect `@astryxdesign/core/locales/` in `node_modules` to enumerate every built-in message key.
  - Create `qsystem-packages/apps/web/src/lib/astryx-vi.ts` exporting `viMessages` with accurate Vietnamese translations for all Astryx built-in controls (close, cancel, search, filter, sort, pagination, calendar weekdays/months, empty results, etc.).
  - Update `qsystem-packages/apps/web/src/lib/theme.tsx` to import `qsystemTheme` + `./themes/qsystem.css` alongside `themes` from `./astryx-themes`, wrap children with Astryx `<Theme theme={activeTheme} mode={preference}>` and `<InternationalizationProvider locale="vi-VN" messages={{ 'vi-VN': viMessages }}>`, sync `data-theme`, `<meta name="color-scheme">`, and cross-tab `storage` events for both mode and preset.
  - Verify `THEME_SCRIPT` in `layout.tsx` matches Astryx's SSR `data-theme` attribute so first paint never flashes.

- [ ] **Step 5: Implement `src/components/ui/*` primitives using Astryx + `stylex.create()`**
  - Inspect exact props via `npm run astryx -- component Toast`, `Banner`, `Skeleton`, `Card`, `AlertDialog`, `Drawer`, `Breadcrumbs`, `Button` before coding.
  - Implement `ToastHost.tsx`, `PageState.tsx`, `PageHeader.tsx`, `KpiGrid.tsx`, `ConfirmDialog.tsx`, `DetailDrawer.tsx`, and barrel `index.ts` strictly using `@astryxdesign/core/*` + `stylex.create()` + Astryx tokens.
  - Update `qsystem-packages/apps/web/src/components/ToastHost.tsx` to re-export `ToastRegion` from `./ui/ToastHost`.

- [ ] **Step 6: Verify tests and typecheck pass**
  - Run: `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm test -- test/theme.spec.tsx test/ui-primitives.spec.tsx; pnpm typecheck`
  - Expected: PASS, exit code `0`.

- [ ] **Step 7: Commit**
  - `git add qsystem-packages/apps/web/src/themes/ qsystem-packages/apps/web/src/lib/ qsystem-packages/apps/web/src/components/ qsystem-packages/apps/web/src/app/layout.tsx qsystem-packages/apps/web/test/`
  - `git commit -m "feat(web): add built qsystem Astryx theme, vi-VN i18n, and StyleX UI primitives"`

---

### Task 3: Migrate App Shell (`AppShell`, `TopNav`, `SideNav`, `AppLauncher`, `GlobalCommandHost`) & `/login`

**Files:**
- Create: `qsystem-packages/apps/web/src/components/shell/shell.styles.ts`
- Modify: `qsystem-packages/apps/web/src/components/shell/AppWorkspaceShell.tsx`
- Modify: `qsystem-packages/apps/web/src/components/shell/AppLauncher.tsx`
- Modify: `qsystem-packages/apps/web/src/components/shell/SessionGuard.tsx`
- Modify: `qsystem-packages/apps/web/src/components/search/GlobalCommandHost.tsx`
- Delete: `qsystem-packages/apps/web/src/components/shell/shell.css`, `qsystem-packages/apps/web/src/components/search/palette.css`
- Create: `qsystem-packages/apps/web/src/app/login/login.styles.ts`
- Modify: `qsystem-packages/apps/web/src/app/login/page.tsx`
- Delete: `qsystem-packages/apps/web/src/app/login/login.css`
- Test: `qsystem-packages/apps/web/test/app-shell.spec.tsx`, `qsystem-packages/apps/web/test/command-palette.spec.tsx`, `qsystem-packages/apps/web/test/login-page.spec.tsx`

**Interfaces:**
- Consumes: `src/components/ui` (`ToastRegion`, `toast`, `PageState`), `src/lib/theme`, Astryx `AppShell`, `TopNav`, `SideNav`, `CommandPalette`, `Popover`, `Dialog`, `DropdownMenu`, `Avatar`, `Badge`, `Button`, `IconButton`, `TextInput`, `Card`, `Banner`.
- Produces:
  - `AppWorkspaceShell`: persistent Astryx `AppShell` frame wrapping all `(workspace)` routes with `#qs-main-content` skip-link target, `TopNav` (`AppLauncher`, `⌘K` search button, `+ Giao việc mới`, Notifications link/badge, user profile menu with logout cache/cookie purge — NO theme toggle in TopNav), and contextual `SideNav` per active module (`QTask`, `QHRM`, `QCRM`, `QSocial`).
  - `GlobalCommandHost`: Astryx `CommandPalette` with `⌘K`/`Ctrl+K` hotkey and IME-safe `Enter` (`isComposing || keyCode === 229`).
  - `/login`: Astryx `login-split` screen (brand showcase panel + credential card + forgot-password `Dialog`).

- [ ] **Step 1: Inspect Astryx shell, command palette, and login templates**
  - Run `npm run astryx -- template AppShellTopNavWithSideNav --skeleton`, `template login-split --skeleton`, `component AppShell`, `component TopNav`, `component SideNav`, `component CommandPalette`, `component Dialog`, `component Popover`.

- [ ] **Step 2: Update shell, command palette, and login tests for Astryx accessibility contracts**
  - Review `test/app-shell.spec.tsx`, `test/command-palette.spec.tsx`, and `test/login-page.spec.tsx`; remove any `.qs-*` class assertions while keeping all behavioral assertions:
    - Contextual sidebar swaps to QHRM on `/org` while TopNav controls stay intact.
    - No theme toggle button in TopNav.
    - `AppLauncher` filters Vietnamese sub-functions without diacritics, filters by RBAC role, and persists pinned favorites in `localStorage`.
    - `GlobalCommandHost` ignores `Enter` when `isComposing: true` or `keyCode: 229` (IME safety test).
    - `/login` validates empty fields (moving focus to first invalid field), shows Vietnamese error banner on 401, opens/closes forgot-password dialog cleanly, and preserves `autoComplete`.

- [ ] **Step 3: Migrate `AppLauncher`, `GlobalCommandHost`, `SessionGuard`, and `AppWorkspaceShell` to Astryx + StyleX**
  - Replace all `@qsystem/ui` imports and `shell.css`/`palette.css` classes with Astryx primitives and `shell.styles.ts` (`stylex.create()` using Astryx token vars).
  - Preserve logout cleanup (`clearApiCache()`, purge `qsystem:*` `localStorage`, `; Secure` cookie flag on HTTPS) and `<search>` landmark in `AppLauncher`.
  - Delete `shell.css` and `palette.css`.

- [ ] **Step 4: Migrate `/login` to Astryx `login-split` + `login.styles.ts`**
  - Left column: distinctive QSystem brand showcase panel (Sapphire-Navy gradient/accent surface using Astryx theme tokens, QTS logo with `width`/`height` + `fetchPriority="high"`, concise value proposition).
  - Right column: Astryx `Card` with `TextInput` (`email` + `password` with visibility toggle), `Button` (`variant="primary"`), error `Banner`, and forgot-password `Dialog` (preserving pointer-down/click backdrop drag protection).
  - Delete `login.css`.

- [ ] **Step 5: Run tests and typecheck**
  - Run: `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm test -- test/app-shell.spec.tsx test/command-palette.spec.tsx test/login-page.spec.tsx; pnpm typecheck`
  - Expected: All 3 test files PASS, `tsc --noEmit` exit `0`.

- [ ] **Step 6: Commit**
  - `git add qsystem-packages/apps/web/src/components/shell/ qsystem-packages/apps/web/src/components/search/ qsystem-packages/apps/web/src/app/login/ qsystem-packages/apps/web/test/`
  - `git commit -m "feat(web): migrate AppShell, AppLauncher, CommandPalette, and login to Astryx"`

---

### Task 4: Migrate QTask Module (`/`, `/tasks`, `/projects`, `/calendar`, `/analytics`)

**Files:**
- Create: `qsystem-packages/apps/web/src/components/qtask/qtask.styles.ts`
- Modify: `qsystem-packages/apps/web/src/components/qtask/QTaskWorkspace.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/QTaskOverview.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/MyTasksView.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/TaskDetailContent.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/CreateTaskModal.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/ProjectsView.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/QTaskCalendarView.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qtask/QTaskAnalyticsView.tsx`
- Delete: `qsystem-packages/apps/web/src/components/qtask/qtask.css`
- Test: `qsystem-packages/apps/web/test/qtask.spec.tsx`

**Interfaces:**
- Consumes: `src/components/ui` (`PageHeader`, `KpiGrid`, `PageState`, `DetailDrawer`, `ConfirmDialog`, `toast`), Astryx `Table`, `TabList`, `Card`, `Dialog`, `Selector`, `TextInput`, `TextArea`, `Calendar`, `Badge`, `MoreMenu`, `Button`, `ProgressBar`.
- Produces: Fully Astryx-migrated QTask views mounted on existing routes (`/`, `/?muc=tong-quan`, `/tasks`, `/projects`, `/calendar`, `/analytics`) with zero `@qsystem/ui` or `qtask.css` dependencies.

- [ ] **Step 1: Inspect Astryx table, dashboard, calendar, and form primitives**
  - Run `npm run astryx -- template table-filter --skeleton`, `template dashboard-scorecard --skeleton`, `template work-item-detail --skeleton`, `component Table`, `component Selector`, `component Calendar`, `component TabList`, `component MoreMenu`.

- [ ] **Step 2: Migrate `CreateTaskModal`, `TaskDetailContent`, `QTaskOverview`, and `QTaskWorkspace` (`/`)**
  - Replace all `@qsystem/ui` primitives and `.qtk-*`/`.qx-*` CSS classes with Astryx components + `qtask.styles.ts`.
  - Keep exact route behavior (`/` defaults to `QTaskWorkspace` table/card views; `/?muc=tong-quan` renders `QTaskOverview`), 30s background polling pause when `creating || selectedId !== null` or hidden, `DetailDrawer` split-pane on desktop (`>= 1280px`), and focus-first-invalid validation in `CreateTaskModal`.

- [ ] **Step 3: Migrate `MyTasksView` (`/tasks`), `ProjectsView` (`/projects`), `QTaskCalendarView` (`/calendar`), and `QTaskAnalyticsView` (`/analytics`)**
  - Apply matching Astryx templates (`table-filter`, `dashboard-progress`/`library`, `Calendar`, `dashboard-comparison`) and `qtask.styles.ts`.
  - Delete `qsystem-packages/apps/web/src/components/qtask/qtask.css`.

- [ ] **Step 4: Update and run `test/qtask.spec.tsx` + typecheck**
  - Update any `.qs-*`/`.qtk-*` CSS assertions in `test/qtask.spec.tsx` (such as the old `.qtk__table .qs-table` check) to test rendered Astryx table/drawer/modal roles and behaviors.
  - Run: `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm test -- test/qtask.spec.tsx; pnpm typecheck`
  - Expected: Typecheck exit `0`, zero regressions introduced by migration (verify every QTask UI interaction passes; fix any stale pre-existing mock mismatch only if directly tied to UI selectors).

- [ ] **Step 5: Commit**
  - `git add qsystem-packages/apps/web/src/components/qtask/ qsystem-packages/apps/web/test/qtask.spec.tsx`
  - `git commit -m "feat(web): migrate QTask workspace, tasks, projects, calendar, and analytics to Astryx"`

---

### Task 5: Migrate QHRM Module (`/org` — Overview, Directory, Attendance, Leave & Modals)

**Files:**
- Create: `qsystem-packages/apps/web/src/components/qhrm/qhrm.styles.ts`
- Modify: `qsystem-packages/apps/web/src/app/(workspace)/org/page.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qhrm/QhrmOverview.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qhrm/QhrmDirectory.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qhrm/QhrmAttendance.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qhrm/QhrmLeave.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qhrm/CreateUserModal.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qhrm/CreateLeaveModal.tsx`
- Delete: `qsystem-packages/apps/web/src/components/qhrm/qhrm.css`
- Test: `qsystem-packages/apps/web/test/qhrm.spec.tsx`

**Interfaces:**
- Consumes: `src/components/ui` (`PageHeader`, `KpiGrid`, `PageState`, `DetailDrawer`, `toast`), Astryx `Table`, `TabList`, `Card`, `Dialog`, `Selector`, `TextInput`, `TextArea`, `Avatar`, `Badge`, `MoreMenu`, `Banner`, `Button`.
- Produces: Fully Astryx-migrated `/org` module preserving `?muc=` (`tong-quan`, `phong-ban`, `cham-cong`, `nghi-phep`), `?them-nhan-su=1`, RBAC gating on `+ Thêm nhân sự`, and all pre-existing `QhrmDirectory.tsx` API fetching/state logic verbatim.

- [ ] **Step 1: Migrate `CreateUserModal`, `CreateLeaveModal`, and `QhrmOverview`**
  - Replace `@qsystem/ui` `Modal`, `Form`, `FormField`, `Input`, `Select`, `Button` with Astryx `Dialog`, `TextInput`, `TextArea`, `Selector`, `Button`, `Banner` + `qhrm.styles.ts`.
  - Keep zero native `<select>` elements (Astryx `Selector` uses accessible combobox/listbox), Vietnamese role labels, and focus-first-invalid on submit.

- [ ] **Step 2: Migrate `QhrmDirectory`, `QhrmAttendance`, `QhrmLeave`, and `org/page.tsx`**
  - Preserve ALL existing API calls, caching, state hooks, and business logic in `QhrmDirectory.tsx` intact; replace only JSX primitives and CSS classes with Astryx `Table`, `Card`, `DetailDrawer` (`>= 1280px` split-pane), `Selector`, `MoreMenu`, `Avatar`, `Badge`, `PageState`, `PageHeader`, `KpiGrid` + `qhrm.styles.ts`.
  - Delete `qsystem-packages/apps/web/src/components/qhrm/qhrm.css`.

- [ ] **Step 3: Run `test/qhrm.spec.tsx` and typecheck**
  - Update any `.qs-*`/`.hr-*` selectors in `test/qhrm.spec.tsx` to accessible roles/labels.
  - Run: `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm test -- test/qhrm.spec.tsx; pnpm typecheck`
  - Expected: `tsc --noEmit` exit `0`, zero Astryx UI regressions.

- [ ] **Step 4: Commit**
  - `git add qsystem-packages/apps/web/src/components/qhrm/ qsystem-packages/apps/web/src/app/(workspace)/org/ qsystem-packages/apps/web/test/qhrm.spec.tsx`
  - `git commit -m "feat(web): migrate QHRM directory, attendance, and leave views to Astryx"`

---

### Task 6: Migrate QCRM Module (`/crm` — Overview, Customers, Contacts, Opportunities, Reports)

**Files:**
- Create: `qsystem-packages/apps/web/src/components/qcrm/qcrm.styles.ts`
- Modify: `qsystem-packages/apps/web/src/app/(workspace)/crm/page.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qcrm/CrmRowMenu.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qcrm/CrmOverviewView.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qcrm/CrmCustomersView.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qcrm/CrmContactsView.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qcrm/CrmOpportunitiesView.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qcrm/CrmReportsView.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qcrm/CrmCustomers.tsx`
- Delete: `qsystem-packages/apps/web/src/components/qcrm/qcrm.css`
- Test: `qsystem-packages/apps/web/test/qcrm.spec.tsx`

**Interfaces:**
- Consumes: `src/components/ui` (`PageHeader`, `KpiGrid`, `PageState`, `DetailDrawer`, `ConfirmDialog`, `toast`), Astryx `TabList`, `Table`, `Card`, `Dialog`, `Selector`, `TextInput`, `MoreMenu`, `Badge`, `Button`.
- Produces: Fully Astryx-migrated `/crm` module with stage tabs, sortable/filterable tables, `DetailDrawer` split-pane on desktop (`>= 1280px`), and Astryx `MoreMenu` in `CrmRowMenu`.

- [ ] **Step 1: Migrate `CrmRowMenu`, `CrmOverviewView`, and `CrmReportsView`**
  - Rebuild `CrmRowMenu.tsx` directly on Astryx `MoreMenu` / `DropdownMenu` (inheriting full arrow-key and `Escape` keyboard contract).
  - Migrate `CrmOverviewView` and `CrmReportsView` onto Astryx `dashboard` layout (`PageHeader`, `KpiGrid`, `Card`, `Table`, `Badge`, `Selector`) + `qcrm.styles.ts`.

- [ ] **Step 2: Migrate `CrmCustomersView`, `CrmContactsView`, `CrmOpportunitiesView`, `CrmCustomers`, and `crm/page.tsx`**
  - Replace all `@qsystem/ui` primitives and `.crm-*`/`.qx-*` classes with Astryx `TabList`, `Table`, `DetailDrawer`, `Dialog`, `ConfirmDialog`, `Selector`, `TextInput`, `Badge` + `qcrm.styles.ts`.
  - Delete `qsystem-packages/apps/web/src/components/qcrm/qcrm.css`.

- [ ] **Step 3: Run `test/qcrm.spec.tsx` and typecheck**
  - Update any `.qs-*`/`.crm-*` selectors in `test/qcrm.spec.tsx` to accessible roles/labels (preserving split-pane desktop `role="region"` assertions).
  - Run: `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm test -- test/qcrm.spec.tsx; pnpm typecheck`
  - Expected: `tsc --noEmit` exit `0`, zero Astryx UI regressions.

- [ ] **Step 4: Commit**
  - `git add qsystem-packages/apps/web/src/components/qcrm/ qsystem-packages/apps/web/src/app/(workspace)/crm/ qsystem-packages/apps/web/test/qcrm.spec.tsx`
  - `git commit -m "feat(web): migrate QCRM views and row menus to Astryx"`

---

### Task 7: Migrate QSocial Module (`/social`)

**Files:**
- Create: `qsystem-packages/apps/web/src/components/qsocial/qsocial.styles.ts`
- Modify: `qsystem-packages/apps/web/src/app/(workspace)/social/page.tsx`
- Modify: `qsystem-packages/apps/web/src/components/qsocial/QSocialWorkspace.tsx`
- Delete: `qsystem-packages/apps/web/src/components/qsocial/qsocial.css`
- Test: `qsystem-packages/apps/web/test/qsocial.spec.tsx`

**Interfaces:**
- Consumes: `src/components/ui` (`PageHeader`, `PageState`, `ConfirmDialog`, `toast`), Astryx `Card`, `TabList`, `Avatar`, `Badge`, `TextArea`, `TextInput`, `Button`, `MoreMenu`, `Dialog`, `Banner`.
- Produces: Fully Astryx-migrated `/social` feed preserving channel sidebar, feed/following/saved tabs, post composer, reactions, comments, IME-safe `Enter`, and `content-visibility: auto` on below-the-fold post cards (`n+4`).

- [ ] **Step 1: Migrate `QSocialWorkspace.tsx` and `social/page.tsx` to Astryx + `qsocial.styles.ts`**
  - Replace all `@qsystem/ui` and `.qso__*`/`.qx-*` styles with Astryx components (`Card`, `TabList`, `Avatar`, `Badge`, `TextArea`, `MoreMenu`, `Dialog`, `Banner`, `Button`) and `qsocial.styles.ts`.
  - Keep IME guard (`event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229`) on composer and comment inputs, and keep `content-visibility: auto` + `contain-intrinsic-size` for off-screen cards (`index >= 3`).
  - Delete `qsystem-packages/apps/web/src/components/qsocial/qsocial.css`.

- [ ] **Step 2: Add IME safety check and run `test/qsocial.spec.tsx` + typecheck**
  - Ensure `test/qsocial.spec.tsx` asserts IME composition does not prematurely submit comments and has no legacy `.qs-*`/`.qso__*` class coupling.
  - Run: `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm test -- test/qsocial.spec.tsx; pnpm typecheck`
  - Expected: `tsc --noEmit` exit `0`, zero Astryx UI regressions.

- [ ] **Step 3: Commit**
  - `git add qsystem-packages/apps/web/src/components/qsocial/ qsystem-packages/apps/web/src/app/(workspace)/social/ qsystem-packages/apps/web/test/qsocial.spec.tsx`
  - `git commit -m "feat(web): migrate QSocial internal feed to Astryx"`

---

### Task 8: Migrate Utility Routes (`/files`, `/notifications`, `/account`) & Error/Loading Boundaries

**Files:**
- Create: `qsystem-packages/apps/web/src/app/(workspace)/files/files.styles.ts`
- Modify: `qsystem-packages/apps/web/src/app/(workspace)/files/page.tsx`
- Delete: `qsystem-packages/apps/web/src/components/files/files.css`
- Create: `qsystem-packages/apps/web/src/app/(workspace)/notifications/notifications.styles.ts`
- Modify: `qsystem-packages/apps/web/src/app/(workspace)/notifications/page.tsx`
- Delete: `qsystem-packages/apps/web/src/components/notifications/notifications.css`
- Create: `qsystem-packages/apps/web/src/app/(workspace)/account/account.styles.ts`
- Modify: `qsystem-packages/apps/web/src/app/(workspace)/account/page.tsx`
- Delete: `qsystem-packages/apps/web/src/components/account/account.css`
- Modify: `qsystem-packages/apps/web/src/app/(workspace)/PageHeading.tsx`
- Modify: `qsystem-packages/apps/web/src/app/(workspace)/loading.tsx`
- Modify: `qsystem-packages/apps/web/src/app/error.tsx`
- Modify: `qsystem-packages/apps/web/src/app/global-error.tsx`
- Modify: `qsystem-packages/apps/web/src/app/not-found.tsx`
- Test: `qsystem-packages/apps/web/test/{files-page,notifications,account-page,route-boundaries}.spec.tsx`

**Interfaces:**
- Consumes: `src/components/ui` (`PageHeader`, `PageState`, `ConfirmDialog`, `toast`), `src/lib/theme` (`useTheme` including `preference`, `setPreference`, `preset`, `setPreset`), Astryx `Breadcrumbs`, `TabList`, `Table`, `Card`, `ListItem`, `Dialog`, `AlertDialog`, `MoreMenu`, `TextInput`, `RadioList`/`SegmentedControl`, `Switch`, `Banner`, `Center`, `Skeleton`, `Badge`, `Avatar`, `Button`.
- Produces:
  - `/files`: Astryx `file-explorer` styling (preserving folder navigation, `<search>` landmark, list/grid toggle, create folder/upload/rename/share dialogs, and `ConfirmDialog` delete).
  - `/notifications`: Astryx `table-inbox` layout (filter tabs, unread badges, mark-read/retry flows).
  - `/account`: Astryx `settings` layout with profile form, fail-closed password change form, **Chế độ màu** selector (`Sáng` / `Tối` / `Theo hệ thống`), and **Chủ đề Astryx** selector (`QSystem` / `Stone` / `Neutral`).
  - Route boundaries (`error`, `global-error`, `not-found`, `loading`) rendered with Astryx `Center`/`Card`/`Banner`/`Skeleton`/`Button` (removing legacy `#111317`/`#f6f8fb` inline hexes and `.qs-skeleton` class).

- [ ] **Step 1: Inspect `file-explorer`, `table-inbox`, and `settings-sidebar` templates**
  - Run `npm run astryx -- template file-explorer --skeleton`, `template table-inbox --skeleton`, `template settings-sidebar --skeleton`, `component Breadcrumbs`, `component ListItem`, `component RadioList`, `component Center`.

- [ ] **Step 2: Migrate `/files`, `/notifications`, and `/account`**
  - Migrate `files/page.tsx`, `notifications/page.tsx`, and `account/page.tsx` onto Astryx components + StyleX files; add the **Chủ đề Astryx** (`QSystem` / `Stone` / `Neutral`) selector alongside the 3-state color mode selector in `account/page.tsx`.
  - Delete `files.css`, `notifications.css`, and `account.css`.

- [ ] **Step 3: Migrate `PageHeading.tsx`, `loading.tsx`, `error.tsx`, `global-error.tsx`, and `not-found.tsx`**
  - Replace `@qsystem/ui` `LoadingSkeleton` and custom CSS in route boundaries with Astryx `Center`, `Card`, `Banner`, `Button`, `Skeleton` + StyleX (keep `global-error.tsx` self-contained with Astryx CSS tokens / `color-scheme: dark light` so it still renders if root layout fails).

- [ ] **Step 4: Update `route-boundaries.spec.tsx` & `account-page.spec.tsx`, then verify all 4 test suites**
  - Update `test/route-boundaries.spec.tsx` to assert Astryx accessible landmarks/roles (`role="alert"`, `role="status"` + `aria-busy="true"`, Vietnamese headings/links/reset) instead of `#111317`/`#f6f8fb`/`.qs-skeleton`.
  - Add an assertion in `test/account-page.spec.tsx` verifying switching both color mode (`Sáng`/`Tối`/`Theo hệ thống`) and Astryx theme preset (`QSystem`/`Stone`/`Neutral`).
  - Run: `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm test -- test/files-page.spec.tsx test/notifications.spec.tsx test/account-page.spec.tsx test/route-boundaries.spec.tsx; pnpm typecheck`
  - Expected: All 4 test files PASS, `tsc --noEmit` exit `0`.

- [ ] **Step 5: Commit**
  - `git add qsystem-packages/apps/web/src/app/ qsystem-packages/apps/web/src/components/ qsystem-packages/apps/web/test/`
  - `git commit -m "feat(web): migrate files, notifications, account, and route boundaries to Astryx"`

---

### Task 9: Retire `@qsystem/ui`, Clean `layers.css` / `globals.css`, and Update CI, Dockerfile & `DESIGN.md`

**Files:**
- Delete: `qsystem-packages/packages/ui/` (entire directory)
- Modify: `qsystem-packages/apps/web/package.json`
- Modify: `qsystem-packages/apps/web/next.config.mjs`
- Modify: `qsystem-packages/apps/web/src/app/layers.css`
- Modify: `qsystem-packages/apps/web/src/app/globals.css`
- Modify: `qsystem-packages/apps/web/Dockerfile`
- Modify: `.github/workflows/ci.yml`
- Modify: `DESIGN.md`
- Modify: `qsystem-packages/pnpm-lock.yaml` (via `pnpm install`)
- Modify: `qsystem-packages/apps/web/test/astryx-foundation.spec.tsx`

**Interfaces:**
- Consumes: Tasks 1–8 (zero remaining `@qsystem/ui` imports in `apps/web/src`).
- Produces:
  - Clean `apps/web/src/app/layers.css`: `@layer reset, astryx-base, astryx-theme, app, utilities;` (no `legacy`).
  - Clean workspace without `packages/ui`, updated `pnpm-lock.yaml`, Docker build, CI pipeline (no `ui` job, `release-gate` needs updated), and Astryx-authoritative `DESIGN.md`.

- [ ] **Step 1: Verify zero remaining `@qsystem/ui`, `.qs-`, or `.qx-` usages in `apps/web/src`**
  - Run: `Set-Location d:\Projects\QSystem; git grep -n "@qsystem/ui\|className=\"[^\"]*q[sx]-\|@import.*styles\.css" qsystem-packages/apps/web/src`
  - Fix any leftover import or legacy class before deleting `packages/ui`.

- [ ] **Step 2: Delete `packages/ui` and remove references from `apps/web`, `Dockerfile`, and CI**
  - Remove `qsystem-packages/packages/ui` recursively.
  - Remove `"@qsystem/ui"` from `apps/web/package.json` (`dependencies`) and `apps/web/next.config.mjs` (`transpilePackages`, `optimizePackageImports`).
  - Remove `legacy` from `apps/web/src/app/layers.css` (`@layer reset, astryx-base, astryx-theme, app, utilities;`) and delete `@import '@qsystem/ui/styles.css' layer(legacy);` from `apps/web/src/app/globals.css`.
  - Update `apps/web/test/astryx-foundation.spec.tsx` to assert the final 5-layer order without `legacy`.
  - Remove `packages/ui` lines from `qsystem-packages/apps/web/Dockerfile`.
  - Remove the `ui` job and remove `ui` from `release-gate.needs` in `.github/workflows/ci.yml`.
  - Run `Set-Location d:\Projects\QSystem\qsystem-packages; pnpm install` to clean `pnpm-lock.yaml`.

- [ ] **Step 3: Replace `DESIGN.md` with Astryx + `qsystem` Theme Specification**
  - Rewrite `DESIGN.md` to establish Astryx Design System (`@astryxdesign/core`), StyleX (`stylex.create()` + `xstyle`), the compiled `qsystem` brand theme (`stone` base + QTS Sapphire-Navy `['#2C568F', '#618DC9']` + `Be Vietnam Pro` / `IBM Plex Sans` / `IBM Plex Mono` weights `400/500/600/700`), cascade layers, and Vietnamese i18n as the authoritative frontend design contract.

- [ ] **Step 4: Run typecheck, unit tests, and production build**
  - Run: `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm typecheck; pnpm test -- test/astryx-foundation.spec.tsx test/theme.spec.tsx test/ui-primitives.spec.tsx test/app-shell.spec.tsx test/command-palette.spec.tsx test/login-page.spec.tsx test/files-page.spec.tsx test/notifications.spec.tsx test/account-page.spec.tsx test/route-boundaries.spec.tsx test/auth-client.spec.ts test/adapters.spec.ts; pnpm build`
  - Expected: `tsc --noEmit` exit `0`, all tests PASS, `next build` exit `0`.

- [ ] **Step 5: Commit**
  - `git add -A qsystem-packages/packages/ui qsystem-packages/pnpm-lock.yaml qsystem-packages/apps/web/ .github/workflows/ci.yml DESIGN.md`
  - `git commit -m "refactor(web): retire @qsystem/ui, remove legacy CSS layer, and update CI/Docker/DESIGN.md"`

---

### Task 10: Update Playwright E2E Suite & Final End-to-End Verification

**Files:**
- Modify: `qsystem-packages/apps/web/e2e/helpers/ui-actions.ts`
- Modify: `qsystem-packages/apps/web/e2e/console-ui.spec.ts`
- Modify: `qsystem-packages/apps/web/e2e/ux-refinement.spec.ts`
- Modify: `qsystem-packages/apps/web/e2e/redesign-e2e.spec.ts`
- Modify: `qsystem-packages/apps/web/e2e/diagnose-overflow.spec.ts`

**Interfaces:**
- Consumes: Final migrated `apps/web` (Tasks 1–9).
- Produces: CI-ready Playwright E2E suite aligned with Astryx ARIA roles, `qsystem` theme tokens, and `/account` theme switching, plus verified visual evidence across Light, Dark, and mobile viewports.

- [ ] **Step 1: Audit and update `e2e/` selectors, theme switching, and color assertions**
  - Inspect all occurrences of `.qs-`, `.qsc-`, `.qx-`, `rgb(17, 20, 24)`, `rgb(250, 248, 244)`, and topbar theme-toggle clicks across `apps/web/e2e/`.
  - Update `e2e/helpers/ui-actions.ts` and the 4 E2E spec files to:
    - Query shell/navigation/content/menus/dialogs/drawers by ARIA landmarks and accessible names (`navigation`, `banner`, `main`, `dialog`, `region`, `combobox`, `listbox`, `menuitem`).
    - Verify theme switching via `/account` (`Sáng` / `Tối` / `Theo hệ thống` and `QSystem` / `Stone` / `Neutral`), checking `data-theme` attribute and distinct light vs dark computed background/foreground luminance (no hardcoded legacy hex/RGB values).
    - Keep ergonomic assertions: desktop `>= 1280px` split-pane `role="region"` behavior, mobile `>= 44x44px` interactive touch targets, mobile `>= 16px` input font size, zero horizontal overflow, and zero untranslated English Astryx chrome.

- [ ] **Step 2: Run full static, unit, build, and Astryx diagnostic gates**
  - Run:
    - `Set-Location d:\Projects\QSystem\qsystem-packages\apps\web; pnpm typecheck; pnpm test; pnpm build`
    - `npx.cmd @astryxdesign/cli doctor` (verify clean Astryx setup, layer order, and theme build status)
    - `Set-Location d:\Projects\QSystem; git grep -n "@qsystem/ui\|\.qs-\|\.qx-" qsystem-packages/apps/web/src qsystem-packages/apps/web/e2e` (confirm 0 hits).

- [ ] **Step 3: Live browser visual verification (Light, Dark, Mobile)**
  - Start the production or dev server on `http://localhost:3000` and inspect rendered pages via the browser subagent across `/login`, `/`, `/org`, `/crm`, `/social`, `/files`, `/notifications`, `/account` in both **Dark (`qsystem`)** and **Light (`qsystem`)** modes plus mobile (`390px`) viewport:
    - Confirm `getComputedStyle(button).paddingInline !== '0px'` (no broken cascade layers).
    - Confirm QTS Sapphire-Navy accent, Vietnamese typography (`Be Vietnam Pro` / `IBM Plex Sans`), card elevation, readable contrast, and zero horizontal overflow.
    - Leave the frontend server running cleanly on `http://localhost:3000`.

- [ ] **Step 4: Commit**
  - `git add qsystem-packages/apps/web/e2e/`
  - `git commit -m "test(e2e): update Playwright E2E suite for Astryx components and qsystem theme"`
