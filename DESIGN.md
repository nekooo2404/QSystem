---
name: QSystem
description: Không gian làm việc hợp nhất đa phân hệ doanh nghiệp (QTask, QHRM, QCRM, QSocial) — Đặc tả Thiết kế Astryx Design System + StyleX + Chủ đề QTS Sapphire-Navy
colors:
  sapphire-accent: "#2C568F"
  sapphire-accent-dark: "#79ADF6"
  on-accent: "#FFFFFF"
  on-accent-dark: "#0C1119"
  slate-neutral: "#64748B"
  forest-success: "#157339"
  amber-warning: "#A14808"
  crimson-danger: "#B91C1C"
typography:
  heading:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  inner: "4px"
  element: "8px"
  container: "12px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.sapphire-accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.element}"
    padding: "8px 14px"
  field-control:
    rounded: "{rounded.element}"
    padding: "6px 10px"
    height: "36px"
  card-surface:
    rounded: "{rounded.container}"
    padding: "{spacing.md}"
---

# QSystem Design System (`@astryxdesign/core` + StyleX + `qsystem` Theme)

## Overview

Tài liệu `DESIGN.md` là **nguồn chân lý thiết kế duy nhất (single authoritative specification)** cho giao diện web `apps/web` của QSystem trên nền **Astryx Design System (`@astryxdesign/core@0.7.17`)**, **StyleX (`@stylexjs/stylex`)** và chủ đề biên dịch sẵn **`qsystem`** (`@qsystem/ui` và tầng `@layer legacy` đã được gỡ bỏ hoàn toàn).

- **Ngăn xếp giao diện:** `@astryxdesign/core@0.7.17` (import theo từng subpath như `@astryxdesign/core/Button`, `@astryxdesign/core/Card`, `@astryxdesign/core/Table`, `@astryxdesign/core/Drawer`, `@astryxdesign/core/Dialog`, `@astryxdesign/core/TextInput`, `@astryxdesign/core/VStack`, `@astryxdesign/core/HStack`, `@astryxdesign/core/TabList`, `@astryxdesign/core/Badge`).
- **Tạo kiểu:** StyleX (`@stylexjs/stylex` + `@stylexswc/nextjs-plugin` với `useCSSLayers: true`) và CSS token Astryx từ `@astryxdesign/core/theme/tokens.stylex`.
- **Biểu tượng:** Duy nhất `lucide-react` với `aria-hidden="true"` cho icon trang trí; không dùng emoji làm icon điều hướng hay nhãn phân loại.
- **Bản địa hóa tiếng Việt 100% (`vi-VN`):** `<InternationalizationProvider locale="vi-VN" messages={viMessages}>` kết hợp `apps/web/src/lib/astryx-vi.ts`. Không để lộ enum kỹ thuật (`ACTIVE`, `PENDING`, `FINALIZED`, `DIRECTOR`, `Legal Hold`, `AuditLog`) lên giao diện cuối.

---

## Colors

Chủ đề `qsystemTheme` (`apps/web/src/themes/qsystem.ts`) kế thừa `stoneTheme` và biên dịch trước bằng `npm run theme:build` thành `src/themes/qsystem.css` theo công thức `astryx-oklch-v2` (`vibrancy: 50`, tự cân bằng tương phản WCAG AA trong cả Light và Dark qua hàm CSS `light-dark()`).

| Token CSS | Light Mode | Dark Mode | Vai trò sử dụng |
| :--- | :--- | :--- | :--- |
| `--color-accent` | `#2C568F` | `#79ADF6` | Nút chính, điểm nhấn thương hiệu QTS Sapphire-Navy, thanh tiến độ, `accent-color`, `caret-color` |
| `--color-on-accent` | `#FFFFFF` | `#0C1119` | Chữ/icon đặt trên nền `--color-accent` |
| `--color-accent-muted` | `light-dark()` OKLCH | `light-dark()` OKLCH | Nền nhấn nhẹ, vùng chọn văn bản (`::selection`), mục đang chọn |
| `--color-background-body` | `#F2F6FB` (Cool Ice) | `#090F1A` (Sapphire Ink 0) | Nền khung ứng dụng toàn cục |
| `--color-background-card` / `--color-background-surface` | `#FFFFFF` | `#111B2B` (Sapphire Ink 1) | `<Card>`, `<Drawer>`, `<Dialog>`, bảng dữ liệu, ô nhập liệu |
| `--color-background-muted` | `#EBF1F8` | `#172438` (Sapphire Ink 2) | Đầu bảng (`thead`), ô phụ, vùng trạng thái rỗng |
| `--color-background-popover` | `#FFFFFF` | `#142134` (Sapphire Ink 3) | Popover, dropdown, trình đơn nổi |
| `--color-text-primary` | `#0F1C2E` (≥ 7:1) | `#F1F5FB` (≥ 7:1) | Tiêu đề, nội dung chính, giá trị KPI |
| `--color-text-secondary` | `#52647C` (≥ 4.5:1) | `#8D9FB8` (≥ 4.5:1) | Mô tả phụ, nhãn cột, ngày giờ, thanh cuộn |
| `--color-border` | `#DCE5F0` | `#1F2E44` | Viền thẻ, viền bảng, đường phân cách (`border-bottom`) |
| `--color-border-emphasized` | `#C4D3E4` | `#2E425F` | Trạng thái hover ô nhập, phân tách khối nhấn |
| `--color-success` / `--color-text-green` | `#157339` | Cân bằng OKLCH AA | Đã duyệt, Hoàn tất, Đang hiệu lực, Đang hoạt động |
| `--color-warning` / `--color-text-yellow` | `#A14808` | Cân bằng OKLCH AA | Chờ duyệt, Sắp hết hạn, Đi muộn, Nháp |
| `--color-error` / `--color-text-red` | `#B91C1C` | Cân bằng OKLCH AA | Từ chối, Lưu giữ pháp lý, Hành động xóa |
| `--color-info` / `--color-text-blue` | `#2C568F` | Cân bằng OKLCH AA | Thông tin, Đã chốt, Đang diễn ra |

- **Chế độ hiển thị (`apps/web/src/lib/theme.tsx`):** Mặc định `'light'` + preset `'qsystem'`; hỗ trợ `'dark' | 'light' | 'system'` và 3 preset `'qsystem' | 'stone' | 'neutral'` với thẻ xem trước giao diện (dùng `color-scheme: only light / only dark` kèm nền và chữ tường minh) tại `/setting` cùng script chặn FOUC (`THEME_SCRIPT`) và `:root { color-scheme: light dark; }`.
- **Quy tắc bắt buộc:** Chỉ sử dụng token `--color-*` hợp lệ trong `src/themes/qsystem.css`. Tuyệt đối không dùng biến không tồn tại (`--astryx-*`, `--color-border-subtle`) hay mã màu hex cứng từ nền tảng ngoài.

---

## Typography

Ba họ chữ hỗ trợ đầy đủ tiếng Việt tải qua `next/font/google` (`subsets: ['latin', 'vietnamese']`, `display: 'swap'`, độ đậm `400, 500, 600, 700`):

| Vai trò | Token Astryx | Họ chữ | Cấu hình & Quy chuẩn |
| :--- | :--- | :--- | :--- |
| Tiêu đề & KPI | `--font-family-heading` | `Be Vietnam Pro` | `heading` (`1–2: semibold`, `3–4: bold`), `text-wrap: balance` trên `h1..h6, th` |
| Nội dung & Điều khiển | `--font-family-body` | `IBM Plex Sans` | `scale: { base: 14, ratio: 1.2 }`, `text-wrap: pretty` trên `p, blockquote` |
| Mã, Số liệu, Tiền VNĐ, Ngày giờ | `--font-family-code` | `IBM Plex Mono` | `font-variant-numeric: tabular-nums` trên `code, time, output, table td, table th` |

- Giữ nhãn nút, tiêu đề cột và điều hướng ở dạng **sentence case** rõ ràng, đầy đủ dấu tiếng Việt.

---

## Layout

- **Thứ tự 5 tầng CSS (`apps/web/src/app/layers.css`):**
  ```css
  @layer reset, astryx-base, astryx-theme, app, utilities;
  ```
  Mọi luật CSS ứng dụng trong `apps/web/src/app/globals.css` **phải nằm trong `@layer app`**; không đặt luật ngoài `@layer`.
- **Khung trang (`AppWorkspaceShell` + `shell.styles.ts`):**
  - `mainTarget`: `maxWidth: 1536px`, `overflowX: 'clip'` (giữ nguyên `position: sticky` cho bảng và thanh công cụ con), `paddingBottom: '76px'` trên mọi độ rộng để tránh nút nổi Messenger ở góc dưới phải che khuất nút lưu biểu mẫu.
- **Lưới biểu mẫu & thẻ phản hồi (Responsive Grids):**
  - Mọi lưới nhiều cột dùng `grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr))` cho biểu mẫu và `minmax(min(260px, 100%), 1fr)` cho hàng thẻ phân tích — không bao giờ dùng số cột cứng `1fr 1fr 1fr 1fr 1fr` gây vỡ khung trên màn hình 320px–768px.
- **Hiệu năng hiển thị danh sách dài:** Sử dụng `.qs-deferred-row` (`content-visibility: auto; contain-intrinsic-size: auto 56px;`) cho danh sách dài và bảng nhiều dòng.

---

## Elevation & Depth

- Phân tầng chiều sâu dựa trên bề mặt token Astryx (`--color-background-body` → `--color-background-surface` → `--color-background-muted`) kết hợp viền `1px solid var(--color-border)`.
- Tránh tuyệt đối **thẻ lồng thẻ (Card-in-Card)**: bên trong `<DetailDrawer>` sử dụng vùng phẳng `.qhrm-drawer-section` ngăn cách bằng `border-bottom: 1px solid var(--color-border)`; bên trong `<Card>` sử dụng `<EmptyState inline />` thay vì lồng thêm `<Card variant="muted">`.
- Bóng đổ nhẹ dùng token `--shadow-med` cho popover/menu nổi và cửa sổ chat nổi.

---

## Shapes

- **Bo góc (`radius: { base: 4, multiplier: 1 }`):**
  - `--radius-inner: 4px` — phần tử nhỏ trong bảng/chip.
  - `--radius-element: 8px` — `<Button>`, `<TextInput>`, `.qhrm-field-control`, `<Badge>`.
  - `--radius-container: 12px` — `<Card>`, `<Dialog>`, khung bảng.
  - `--radius-full: 9999px` — `<Avatar>`, chấm trạng thái, nút tròn.
- **Chuyển động (`motion`):** `fast: 125ms`, `medium: 280ms`, `slow: 640ms`, `character: 'crisp'`. Mọi chuyển động tịnh tiến/phóng to (`transform`) và chuyển tiếp thanh tiến độ chỉ kích hoạt trong `@media (prefers-reduced-motion: no-preference)`.

---

## Components

| Thành phần | Đường dẫn | Quy chuẩn & Hành vi |
| :--- | :--- | :--- |
| **AppWorkspaceShell** | `components/shell/AppWorkspaceShell.tsx` | Thanh bên điều hướng theo phân hệ (QTask, QHRM, QCRM, QSocial) tích hợp bộ chuyển phân hệ `AppLauncher variant="sidebar"` ngay dưới khối `QTS Workspace` cùng vạch nhấn trái `3px` cho mục đang chọn; thanh trên gồm `Breadcrumbs`, tìm nhanh `Ctrl+K`, Messenger Popover, `NotificationPopover`, menu tài khoản. |
| **PageHeader** | `components/ui/PageHeader.tsx` | Tiêu đề trang (`Heading level={1}`), mô tả ngắn gọn và cụm hành động phải bọc dòng gọn gàng (`flex-wrap`). |
| **KpiGrid / KpiCard** | `components/ui/KpiGrid.tsx` | Tối đa 4 chỉ số cốt lõi mỗi nhóm với `tabular-nums`, hộp biểu tượng Sapphire `32×32px` tùy chọn, chú thích chỉ hiển thị xu hướng khi có dữ liệu xác thực. |
| **DetailDrawer** | `components/ui/DetailDrawer.tsx` | Kiến trúc hai chế độ (`>= 1280px`: inline `390px` `role="region"`; `< 1280px`: overlay `<Drawer>` có scrim, đóng bằng `Escape`). Nội dung con dùng `.qhrm-drawer-section` phẳng. |
| **Responsive Tables** | `globals.css` (`.qhrm-timesheet-table`, `.qhrm-data-table`) | Bọc trong `.qhrm-responsive-table-wrap` (`container-type: inline-size`, `tabIndex={0}`, `role="region"`, `<caption className="qsocial-sr-only">`). Cột 1 dùng `<th scope="row">` dính trái; ở `@container (width < 680px)` chuyển dạng thẻ với `data-label` tương ứng từng bảng và `overflow: clip`. |
| **Form Controls** | `@astryxdesign/core/TextInput`, `.qhrm-field-control` | Dùng `TextInput` cho nhập chữ/số; dùng `.qhrm-field-control` (`min-height: 36px`) cho `<select>`, `<input type="date|month|datetime-local">` thay vì tái sử dụng composer textarea. |
| **Progress Bars** | `globals.css` (`.qhrm-progress`) | Dùng thẻ `<progress>` chuẩn HTML5 với `aria-label` rõ ràng và kiểu thống nhất cả Light/Dark. |
| **PageState & WorkspaceSkeleton** | `components/ui/PageState.tsx` | Hợp nhất `LoadingSkeleton`, `WorkspaceSkeleton` (giữ nguyên cấu trúc KPI + khung bảng khi tải), `EmptyState` (có hộp biểu tượng, mô tả, CTA, hỗ trợ `inline` trong `Card`) và `ErrorState`. |
| **Modal Dialogs** | `@astryxdesign/core/Dialog`, `<dialog>` (`StoriesBar`, `MediaGallery`) | Hỗ trợ `overscroll-behavior: contain` trên `dialog:modal` và `dialog::backdrop`, `closedby="any"` + đồng bộ sự kiện `onClose` với React state. |

---

## Do's and Don'ts

### Nên làm (Do's)
- Luôn kiểm tra cả **Dark Mode** và **Light Mode** ở 320px, 768px, 1024px và 1280px+.
- Dùng `:focus-visible` rõ nét (`2px solid var(--color-accent)`) và kích thước chạm tối thiểu `24×24px` (chuột) / `44×44px` (`@media (pointer: coarse)`).
- Giữ 100% tiếng Việt tự nhiên cho người dùng cuối; ánh xạ toàn bộ mã trạng thái sang nhãn Việt hóa.
- Dùng `priority: 'low'` và tạm dừng khi `document.hidden` cho các tác vụ nền (SSE, presence, notification polling).

### Không nên làm (Don'ts)
- Không đặt quy tắc CSS ngoài `@layer` hoặc tạo lại class di sản `.qs-*` / `.qx-*`.
- Không lồng `<Card>` bên trong `<Card>` hay bên trong `<DetailDrawer>`.
- Không dùng biến CSS chưa định nghĩa (`--astryx-*`) hoặc mã màu cứng không đổi theo chủ đề Sáng/Tối.
- Không dùng `scrollbar-width: thin` hay `overflow-x: hidden` trên khung chứa có phần tử `position: sticky`.
- Không tái sử dụng `.qhrm-timesheet-table` (vốn có nhãn mobile cố định cho chấm công) cho bảng lương, tuyển dụng, hiệu suất hay báo cáo.

---

## Cổng Kiểm tra & Chất lượng Frontend

1. `corepack pnpm --filter @qsystem/contracts typecheck`
2. `corepack pnpm --filter web typecheck`
3. `corepack pnpm --filter web test`
4. `corepack pnpm --filter web build`
5. `impeccable doctor --json` (0 lỗi) & `modern-web-guidance legacy-scan apps/web/src --json` (0 cảnh báo)
