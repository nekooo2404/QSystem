---
name: QSystem
description: Không gian làm việc hợp nhất đa phân hệ cho doanh nghiệp — Đặc tả Thiết kế Astryx + StyleX + Chủ đề QSystem
---

# QSystem Design System (`@astryxdesign/core` + StyleX + `qsystem` Theme)

Tài liệu `DESIGN.md` này là **nguồn chân lý thiết kế duy nhất (single authoritative specification)** cho giao diện web `apps/web` của QSystem sau khi hoàn tất chuyển đổi sang **Astryx Design System (`@astryxdesign/core@0.7.17`)**, **StyleX (`@stylexjs/stylex`)** và chủ đề biên dịch sẵn **`qsystem`** (`@qsystem/ui` và tầng `@layer legacy` đã được gỡ bỏ hoàn toàn).

---

## 1. Kiến trúc Nền tảng & Tầng CSS (Cascade Layers)

### 1.1. Ngăn xếp Giao diện
- **Thư viện thành phần:** `@astryxdesign/core@0.7.17` (import theo từng subpath như `@astryxdesign/core/Button`, `@astryxdesign/core/Card`, `@astryxdesign/core/Table`, `@astryxdesign/core/Drawer`, `@astryxdesign/core/Dialog`, `@astryxdesign/core/TextInput`, `@astryxdesign/core/VStack`, `@astryxdesign/core/HStack`, `@astryxdesign/core/Layout`, `@astryxdesign/core/Switch`, `@astryxdesign/core/SegmentedControl`, `@astryxdesign/core/RadioList`).
- **Tạo kiểu (Styling):** StyleX (`@stylexjs/stylex` + `@stylexswc/nextjs-plugin` cấu hình `useCSSLayers: true` trong `apps/web/next.config.mjs`) kết hợp `stylex.create()` và prop `xstyle` trên các component của Astryx, dùng trực tiếp các biến token từ `@astryxdesign/core/theme/tokens.stylex` (`colorVars`, `spacingVars`, `borderVars`, v.v.).
- **Icon:** Duy nhất `lucide-react`. Không dùng emoji làm icon trang trí hoặc nhãn phân loại.

### 1.2. Thứ tự 5 Tầng CSS (`apps/web/src/app/layers.css`)
Tệp `layers.css` được import **đầu tiên** trong `apps/web/src/app/layout.tsx` trước `globals.css` để cố định thứ tự ưu tiên trên toàn ứng dụng:

```css
@layer reset, astryx-base, astryx-theme, app, utilities;
```

- `reset`: `@import '@astryxdesign/core/reset.css';` trong `globals.css`.
- `astryx-base`: `@import '@astryxdesign/core/astryx.css';` trong `globals.css` — style gốc của toàn bộ component Astryx.
- `astryx-theme`: CSS chủ đề đã biên dịch (`src/themes/qsystem.css` và các preset `stone` / `neutral`).
- `app`: quy tắc toàn cục tối thiểu của ứng dụng trong `globals.css` (`accent-color: var(--color-accent)`, `overflow-x: clip` trên `html, body`, màu nền/chữ gốc, scrollbar mỏng dùng token Astryx, `tabular-nums` cho `code, time, output, table td, table th`).
- `utilities`: lớp StyleX biên dịch từ `stylex.create()` (`useCSSLayers: true`).

**Quy tắc bắt buộc:** Không được đặt reset hay luật CSS ngoài `@layer`, không tạo lại tầng `legacy`, và không sử dụng các class di sản `.qs-*` / `.qx-*`.

---

## 2. Chủ đề Thương hiệu `qsystem` & Chế độ Sáng/Tối

### 2.1. Định nghĩa Chủ đề (`apps/web/src/themes/qsystem.ts`)
Chủ đề `qsystemTheme` kế thừa `stoneTheme` (`@astryxdesign/theme-stone/built`) và được biên dịch trước bằng `npm run theme:build` (`astryx theme build ./src/themes/qsystem.ts`) thành `src/themes/qsystem.{js,css,d.ts}` (`__built: true`) để SSR render đúng ngay từ lần vẽ đầu tiên:

- **Bảng màu QTS Sapphire-Navy (`themePalette`, `recipe: 'astryx-oklch-v2'`, `vibrancy: 50`):**
  - Nguồn nhấn thương hiệu: **QTS Sapphire-Navy** `['#2C568F', '#618DC9']` — seed chính `#2C568F` cho Light và tự động cân bằng WCAG AA trong Dark (biên dịch thành `--color-accent: light-dark(#2c568f, #79adf6)` và `--color-on-accent: light-dark(#ffffff, #0c1119)`).
  - Trung tính & Ngữ nghĩa: `neutral: '#64748B'`, `success: '#157339'`, `warning: '#A14808'`, `danger: '#B91C1C'`, `info: '#2C568F'`.
  - Theo dõi tiến độ (`--color-track`): ánh xạ về `var(--color-skeleton)`.
- **Bo góc (`radius: { base: 4, multiplier: 1 }`):**
  - `--radius-inner: 4px`, `--radius-element: 8px` (Button, control), `--radius-container: 12px` (Card, container).
- **Chuyển động (`motion`):**
  - `fast: 125` (125ms), `medium: 280` (280ms), `slow: 640` (640ms), `ratio: 0.75`, `character: 'crisp'`. Tôn trọng `prefers-reduced-motion`.

### 2.2. Chuyển đổi Chế độ & Preset (`/account` + SSR First-Paint)
Quản lý tập trung tại `apps/web/src/lib/theme.tsx` (`ThemeProvider` bọc `<AstryxTheme theme={activeTheme} mode={theme}>`):
- **Mặc định hệ thống:** Chế độ `'dark'` và chủ đề `'qsystem'` (`<html lang="vi" data-theme="dark" data-astryx-theme="qsystem">`).
- **3 chế độ hiển thị (`qsystem-theme` trong `localStorage`):** `'dark'`, `'light'`, `'system'` (lắng nghe `prefers-color-scheme`).
- **3 chủ đề preset (`qsystem-theme-preset` trong `localStorage`):** `'qsystem'` (mặc định), `'stone'`, `'neutral'` — cho phép chuyển trực tiếp trên trang `/account`.
- **Chống nháy giao diện (No-FOUC):** Script inline blocking `THEME_SCRIPT` trong `<head>` của `apps/web/src/app/layout.tsx` đồng bộ `data-theme`, `data-astryx-theme` và `<meta name="color-scheme">` trước khi trình duyệt vẽ khung hình đầu tiên, kết hợp đồng bộ đa tab qua sự kiện `storage`.

---

## 3. Hệ thống Kiểu chữ (Typography)

Ba họ chữ tiếng Việt được tải qua `next/font/google` trong `apps/web/src/app/layout.tsx` (`subsets: ['latin', 'vietnamese']`, `display: 'swap'`, đầy đủ 4 độ đậm `['400', '500', '600', '700']`) và gắn vào biến CSS `--qs-font-display`, `--qs-font-sans`, `--qs-font-mono` mà `qsystemTheme` ánh xạ vào token Astryx:

| Vai trò | Token Astryx | Họ chữ | Độ đậm tải | Cấu hình trong `qsystemTheme` |
| :--- | :--- | :--- | :--- | :--- |
| Tiêu đề & KPI | `--font-family-heading` | `Be Vietnam Pro` | `400, 500, 600, 700` | `heading` (`1: 'semibold'`, `2: 'semibold'`, `3: 'bold'`, `4: 'bold'`) |
| Nội dung & Điều khiển | `--font-family-body` | `IBM Plex Sans` | `400, 500, 600, 700` | `scale: { base: 14, ratio: 1.2 }` |
| Mã, Số liệu, Ngày giờ, Phím tắt | `--font-family-code` | `IBM Plex Mono` | `400, 500, 600, 700` | `font-variant-numeric: tabular-nums` trên `code, time, output, table td, table th` |

- Giữ nhãn bảng, tiêu đề cột và nhãn điều hướng ở dạng **sentence case** rõ ràng, đầy đủ dấu tiếng Việt.

---

## 4. Quy chuẩn StyleX & Component Ứng dụng

### 4.1. Quy tắc Trình biên dịch StyleX (`apps/web/next.config.mjs`)
- `@stylexswc/nextjs-plugin` cấu hình `useCSSLayers: true`, `aliases: { '@/*': ['./src/*'] }`, `unstable_moduleResolution: { type: 'commonJS' }`, `exclude: [/node_modules[\\/]@astryxdesign/]`.
- Mọi style cục bộ phải khai báo tĩnh qua `stylex.create({ ... })` ở cấp module (hoặc tệp `*.styles.ts` đồng vị).
- Không dùng biến động, hàm gọi runtime hay toán tử trải đối tượng không tĩnh bên trong `stylex.create()`.
- Truyền ghi đè layout/spacing vào component Astryx qua `xstyle={styles.example}` (hoặc prop `*Xstyle` chuyên biệt của Astryx như `containerXstyle`, `controlXstyle`). Không viết file `.css` riêng cho từng component/phân hệ.

### 4.2. Thành phần UI Dùng chung (`apps/web/src/components/ui/index.ts`)
Các mẫu giao diện dùng chung giữa `QTask`, `QHRM`, `QCRM`, `QSocial` và các trang hệ thống được chuẩn hóa trên Astryx:
- `DetailDrawer` (`DetailDrawer.tsx`): **kiến trúc hai chế độ (dual-mode)** — tại độ rộng `>= 1280px` (`desktopBreakpointPx = 1280`) hiển thị dạng panel chia cột inline rộng `390px` (`Card`, `role="region"`) để người vận hành tiếp tục quét và chọn dòng trong bảng; dưới `1280px` tự động chuyển thành Astryx `<Drawer>` dạng overlay (`role="dialog"`, `width={390}`, `hasScrim`), đóng bằng `Escape` hoặc chạm nền mờ.
- `PageHeader`, `KpiGrid` / `KpiCard`, `PageState` (`LoadingSkeleton`, `EmptyState`, `ErrorState`), `ConfirmDialog`, và hệ thông báo `ToastRegion` / `toast` (`ToastHost.tsx`).
- **Tỉ lệ Shell Hợp nhất (`AppWorkspaceShell`):** Thanh bên điều hướng, thanh trên tích hợp `AppLauncher`, tìm nhanh `CommandPalette` (`Ctrl+K`), `+ Giao việc mới`, `Thông báo`, `Tài khoản` (chuyển đổi chế độ `Sáng`/`Tối`/`Theo hệ thống` và preset Astryx `QSystem`/`Stone`/`Neutral` đặt tập trung trong `/account`); trang `/login` giữ bố cục 2 cột gọn nhẹ với logo `public/qts-logo.png`.

---

## 5. Bản địa hóa Tiếng Việt (`vi-VN`) & Kỷ luật Nội dung

- `ThemeProvider` bọc toàn bộ ứng dụng bằng `<InternationalizationProvider locale="vi-VN" messages={viMessages}>`.
- `apps/web/src/lib/astryx-vi.ts` mở rộng `@astryxdesign/core/locales/vi-VN.generated.js` để phủ đủ toàn bộ thông điệp nội bộ của Astryx (PowerSearch, RichTextEditor, DiffViewer, List reorder, Comments, MediaPlayer, Keyboard hints, Table, FileInput).
- Mọi nhãn nút, tiêu đề cột, trạng thái, bộ lọc, thông báo lỗi (`humanizeApiError`) và thuộc tính trợ năng (`aria-label`, `placeholder`, `title`) dùng 100% tiếng Việt tự nhiên cho người vận hành cuối; không để lộ enum kỹ thuật (`PENDING`, `SENT`, `FAILED`, `DIRECTOR`, `API_TIMEOUT`) hay tiền tố/thuật ngữ nội bộ lên giao diện.

---

## 6. Cổng Kiểm tra & Chất lượng Frontend

Trước khi hợp nhất thay đổi giao diện vào `apps/web`, bắt buộc vượt qua toàn bộ cổng kiểm tra trong `qsystem-packages`:
1. `corepack pnpm --filter @qsystem/contracts typecheck`
2. `corepack pnpm --filter web typecheck`
3. `corepack pnpm --filter web test`
4. `corepack pnpm --filter web build`
5. Kiểm tra trực quan & responsive cả Dark và Light ở các kích thước mobile (`320px–640px`), tablet (`768px`), desktop gọn (`1024px`) và desktop chuẩn (`1280px+`) để bảo đảm không tràn ngang (`overflow-x: clip`), tương phản WCAG AA và hỗ trợ bàn phím/IME tiếng Việt đầy đủ.
