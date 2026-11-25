# Thiết kế chuyển đổi toàn bộ giao diện QSystem sang Astryx (Phương án 2)

- **Ngày:** 2026-11-25
- **Phạm vi:** Toàn bộ ứng dụng web (`qsystem-packages/apps/web`), gỡ bỏ gói UI nội bộ cũ (`qsystem-packages/packages/ui`), cập nhật CI và Dockerfile liên quan.
- **Mục tiêu lõi:** Thay thế toàn bộ components, page templates và hệ thống theme của QSystem sang **Astryx Design System** (`@astryxdesign/core` + `@stylexjs/stylex`) cùng trình biên dịch StyleX cho mã ứng dụng, mang bản sắc thương hiệu QSystem hiện đại, chuyên nghiệp, nổi bật nhưng dễ chịu khi làm việc dài giờ.

---

## 1. Mục đích & Tầm nhìn sản phẩm

QSystem là nền tảng vận hành doanh nghiệp hợp nhất gồm 4 phân hệ nghiệp vụ (`QTask`, `QHRM`, `QCRM`, `QSocial`) và các khu vực tiện ích (`/login`, `/files`, `/notifications`, `/account`).

Hiện tại, toàn bộ giao diện được xây dựng thủ công trên gói nội bộ `@qsystem/ui` (15 primitive `.qs-*`) cùng 10 file CSS cục bộ `.qx-*`. Việc duy trì thủ công gây phân mảnh bố cục giữa các phân hệ, khó đồng bộ chuẩn tương tác/trợ năng và thiếu tính hệ thống khi mở rộng màn hình mới.

Yêu cầu của người dùng:
- Chuyển toàn bộ **components, templates và themes** sang **Astryx** (`https://github.com/meta/astryx`).
- Phong cách thị giác & cảm nhận: **hiện đại, chuyên nghiệp nhưng đặc sắc, khẳng định thương hiệu QSystem, bắt mắt và thoải mái khi sử dụng lâu dài hằng ngày**.
- Triển khai theo **Phương án 2**: Astryx toàn diện kết hợp **StyleX compiler** (`stylex.create()` + `xstyle`) cho toàn bộ mã bố cục/tùy biến trong `apps/web`, đồng thời **gỡ bỏ hoàn toàn** gói `@qsystem/ui` và toàn bộ CSS cũ.

---

## 2. Mục tiêu, Phi mục tiêu & Điều cần tránh

### Mục tiêu (Goals)
1. **Nâng cấp React 19** (`react@^19`, `react-dom@^19`, `@types/react@^19`, `@types/react-dom@^19`) cho `apps/web` để đáp ứng peer dependency của `@astryxdesign/core` (`>= 19.0.0`) mà vẫn giữ nguyên `next@^15.5.29`.
2. **Thiết lập hoàn chỉnh StyleX cho mã ứng dụng**:
   - Dùng `@stylexswc/nextjs-plugin` trong `next.config.mjs` (giữ nguyên SWC và `next/font/google`).
   - Dùng `@stylexjs/unplugin` (`stylex.vite()`) trong `vitest.config.ts` để mọi file dùng `stylex.create()` chạy mượt trong unit/integration test.
   - Đảm bảo sẵn sàng cho `npx @astryxdesign/cli swizzle <Component>` về sau mà không phát sinh lỗi runtime.
3. **Xây dựng Theme thương hiệu `qsystem` biên dịch tĩnh (Built Theme)**:
   - Khởi tạo bằng `defineTheme({ extends: stoneTheme, ... })` và biên dịch sẵn bằng `npx @astryxdesign/cli theme build` để an toàn 100% với Next.js SSR (không nháy giao diện khi hydrate).
   - Cài đặt và đăng ký thêm 2 theme nền (`stone`, `neutral`) qua `npx @astryxdesign/cli theme add` để người dùng có thể đổi thử trong `/account` trong khi `qsystem` là theme mặc định.
   - Hỗ trợ đủ 3 chế độ màu: `Sáng (light)`, `Tối (dark)`, `Theo hệ thống (system)` đồng bộ liên tab và chống chớp khi tải trang.
4. **Thay thế toàn diện 12 tuyến trang & khung vỏ bằng Astryx Components & Templates**:
   - Dùng trực tiếp các primitive và bố cục mẫu chuẩn của Astryx (`AppShell`, `TopNav`, `SideNav`, `CommandPalette`, `Table`, `TabList`, `Card`, `Dialog`, `AlertDialog`, `Drawer`, `Selector`, `TextInput`, `TextArea`, `Calendar`, `Breadcrumbs`, `Badge`, `Banner`, `Toast`, `Avatar`, `MoreMenu`/`DropdownMenu`, `Switch`, `RadioList`, `Button`, `IconButton`, `VStack`/`HStack`).
   - Toàn bộ phần bố cục bổ sung trong `apps/web` viết bằng `stylex.create()` kết hợp token Astryx (`@astryxdesign/core/theme/tokens.stylex` hoặc biến CSS `--spacing-*`, `--color-*`, `--radius-*`).
5. **Việt hóa đầy đủ ở tầng Design System**:
   - Bọc ứng dụng trong `<InternationalizationProvider locale="vi-VN">` kèm từ điển tiếng Việt cho các chuỗi nội bộ của Astryx (nhãn đóng modal, lọc bảng, phân trang, lịch, command palette...).
6. **Gỡ bỏ hoàn toàn `@qsystem/ui` và CSS cũ**:
   - Xóa thư mục `qsystem-packages/packages/ui`, xóa toàn bộ 10 stylesheet `.qx-*` / module CSS cũ, chỉ giữ `layers.css`, `globals.css` (nhập stylesheet Astryx) và CSS theme đã biên dịch.
   - Cập nhật đồng bộ `pnpm-lock.yaml`, `apps/web/package.json`, `apps/web/next.config.mjs`, `apps/web/Dockerfile` và `.github/workflows/ci.yml`.
7. **Bảo toàn 100% nghiệp vụ, hợp đồng API và bảo mật**:
   - Giữ nguyên mọi URL route, query params (`?muc=`, `?view=`, `?tab=`, `?them-nhan-su=1`), quyền RBAC (`DIRECTOR` / `MANAGER` / `EMPLOYEE`), adapter/cache API, CSP nonce trong `middleware.ts` + `layout.tsx`, và chuẩn trợ năng / IME tiếng Việt.

### Phi mục tiêu (Non-Goals)
- Không thay đổi backend NestJS (`apps/api`), schema Prisma, cơ sở dữ liệu hoặc gói `@qsystem/contracts`.
- Không thay đổi luồng nghiệp vụ, endpoint API, cookie phiên (`qsystem_session`) hoặc cấu trúc định tuyến hiện có.
- Không cài đặt Tailwind CSS.

### Điều cần tránh (Anti-Goals)
- **Không** bọc component Astryx bên trong các wrapper class `.qs-*`/`.qx-*` cũ hoặc giữ lại reset CSS không có `@layer` (sẽ ghi đè `padding` của Astryx trong im lặng).
- **Không** thêm `.babelrc` vào `apps/web` (sẽ tắt SWC và làm hỏng `next/font/google`).
- **Không** ghi đè tay riêng token `--color-accent` mà bỏ qua cơ chế tạo bảng màu `defineTheme` (làm sai tương phản `--color-on-accent`).
- **Không** dùng runtime theme chưa build trong Next.js SSR (gây chớp style component overrides khi hydrate).
- **Không** để lọt chuỗi tiếng Anh mặc định của Astryx trên giao diện tiếng Việt.
- **Không** để sót phiên bản lệch nhau giữa các gói `@astryxdesign/*` (toàn bộ phải đồng nhất cùng phiên bản release, hiện là `0.7.17`).

---

## 3. Các phương án đã cân nhắc & Lựa chọn

| Phương án | Mô tả tóm tắt | Đánh đổi | Trạng thái |
| :--- | :--- | :--- | :--- |
| **Phương án 1** | Astryx toàn diện + Theme thương hiệu `qsystem` + Plain CSS `@layer` + giữ `@qsystem/ui` làm lớp tổ hợp mỏng | Nhanh hơn ở khâu cấu hình bundler/test, nhưng không dùng `stylex.create()` cho mã ứng dụng và không sẵn sàng `swizzle` ngay | Không chọn |
| **Phương án 2** | **Astryx toàn diện + Theme thương hiệu `qsystem` + Compiler StyleX (`@stylexswc/nextjs-plugin` & `@stylexjs/unplugin`) + Xóa hẳn `@qsystem/ui`** | Đồng nhất tuyệt đối theo hệ sinh thái Astryx/StyleX, loại bỏ hoàn toàn nợ kỹ thuật CSS/wrapper cũ và sẵn sàng `swizzle` component về sau; đổi lại cần cấu hình chuẩn SWC/Vite plugin và cập nhật CI/Dockerfile/tests | **Đã chọn** |
| **Phương án 3** | Dùng theme có sẵn không tùy biến thương hiệu, thay ruột bên trong API `@qsystem/ui` cũ | Ít sửa test hơn nhưng mất dấu ấn thương hiệu QSystem và không tận dụng được page templates của Astryx | Không chọn |

---

## 4. Ràng buộc kỹ thuật & Môi trường

1. **Chiến lược tích hợp một nhánh (Single-Branch Cutover — Quyết định của kỹ sư):**
   - Toàn bộ Giai đoạn 0–5 thực hiện trên cùng một nhánh chuyển đổi và chỉ hoàn tất/chuyển giao sau khi Giai đoạn 5 xanh toàn bộ (không merge từng mảnh lẻ lên `main` qua `release-gate`).
   - Do `packages/ui/package.json` hiện khai báo trực tiếp `react@^18.3.1` trong `dependencies`, ở **Giai đoạn 0** cần tạm chuyển `packages/ui` sang `peerDependencies` React 19 (hoặc đồng bộ React 19 trong workspace) và bọc tạm `@import '@qsystem/ui/styles.css' layer(legacy);` (trước `astryx-base`) trong thời gian chuyển đổi cuốn chiếu các màn hình (Giai đoạn 1–4) để tránh lỗi dual-React và tránh mất giao diện trên các tuyến chưa chuyển. Sang **Giai đoạn 5**, gỡ bỏ hoàn toàn `layer(legacy)` và xóa hẳn `packages/ui`.
2. **Quản lý gói (`pnpm@10.0.0`)**:
   - Mọi cài đặt thực hiện trong `qsystem-packages/` bằng `pnpm`.
   - Toàn bộ gói `@astryxdesign/*` (`core`, `cli`, `theme-stone`, `theme-neutral`) khóa chung một phiên bản (`0.7.17`) và đặt trong `pnpm-workspace.yaml` mục miễn trì hoãn phát hành nếu cần (`minimumReleaseAgeExclude: ['@astryxdesign/*']`).
   - Thêm script tiện ích trong `apps/web/package.json`: `"astryx": "node ../../node_modules/@astryxdesign/cli/clients/cli/bin/astryx.mjs"` (xác minh đường dẫn thực tế sau khi cài) và `"theme:build"` để biên dịch lại theme thương hiệu.
3. **Next.js `15.5.29` + `@stylexswc/nextjs-plugin@0.20.1` + CSP Nonce**:
   - `@stylexswc/nextjs-plugin` biên dịch `stylex.create()` trong `apps/web/src/**` (tuyệt đối không chạy compiler lên `node_modules/@astryxdesign`, vì CSS của Astryx đã biên dịch sẵn trong `@astryxdesign/core/astryx.css`).
   - `@stylexswc/nextjs-plugin@0.20.1` hỗ trợ cả Webpack, Rspack và Turbopack. Trong bước **Foundation Smoke Test**, cần xác minh thực tế `next dev --turbopack` lẫn `next build`; nếu Next 15.5 + Turbopack có xung đột loader với plugin SWC trên Windows, chuyển script `dev` về `next dev --port 3000` (Webpack + SWC vẫn giữ `next/font`).
   - Giữ nguyên `middleware.ts` phát sinh `nonce` CSP cho inline `THEME_SCRIPT` trong `layout.tsx`.
4. **Thứ tự Cascade Layers (Bắt buộc cho Next.js)**:
   - Tạo file tách biệt `apps/web/src/app/layers.css` chỉ chứa một dòng khai báo thứ tự tầng:
     ```css
     @layer reset, legacy, astryx-base, astryx-theme, app, utilities;
     ```
     *(Xóa tầng `legacy` khỏi khai báo ở Giai đoạn 5 sau khi đã chuyển xong 100% màn hình và xóa `packages/ui`.)*
   - Trong `apps/web/src/app/layout.tsx`, `import './layers.css';` phải đứng **đầu tiên**, trước `import './globals.css';`, trước module theme và trước mọi component import (tránh Next.js hoist `@import` lên trên dòng `@layer`).
   - `globals.css` chỉ nhập `@astryxdesign/core/reset.css`, `@astryxdesign/core/astryx.css`, và các quy tắc nền tối thiểu (như biến font từ `next/font`, skip-link, `color-scheme`, scrollbar chuẩn) đặt tường minh bên trong `@layer app { ... }`.
5. **Môi trường kiểm thử Vitest (`jsdom`) & Playwright E2E**:
   - Thêm `stylex.vite()` từ `@stylexjs/unplugin` vào `apps/web/vitest.config.ts` (giới hạn vào mã `src/`, loại trừ `node_modules/@astryxdesign`).
   - Bổ sung jsdom polyfill/shim trong `apps/web/test/setup.ts` cho các Web API hiện đại mà Astryx sử dụng (`HTMLDialogElement.prototype.showModal`/`close`, Popover API `showPopover`/`hidePopover`/`togglePopover`, `ResizeObserver`, `window.matchMedia`, `Element.prototype.scrollIntoView`).
   - Bộ kiểm thử **Playwright E2E** (`apps/web/e2e/console-ui.spec.ts`, `ux-refinement.spec.ts`, `redesign-e2e.spec.ts`, là cổng chặn trong `release-gate` của `.github/workflows/ci.yml`) phải được cập nhật ở Giai đoạn 5 để bỏ các selector class `.qs-*`/`.qsc-*` cũ và mã RGB cứng của theme cũ, chuyển sang kiểm tra theo vai trò truy cập (ARIA roles), token Astryx và các ràng buộc công thái học (vùng chạm di động `>= 44px`, cỡ chữ ô nhập di động `>= 16px`, chiều cao thanh đầu trang gọn gàng).
6. **Bảo vệ thay đổi cục bộ sẵn có ngoài phạm vi UI**:
   - Không chạm vào `.gitignore`, `package.json`/`package-lock.json` ở thư mục cha `d:\Projects\QSystem`, `apps/web/scripts/`, `qsystem-packages/screenshots/`.
   - Giữ nguyên logic gọi API/dữ liệu trong `QhrmDirectory.tsx` và các adapter, chỉ thay lớp hiển thị sang Astryx.

---

## 5. Kiến trúc chi tiết

### 5.1. Hệ thống Theme thương hiệu `qsystem`

- **Thay thế hoàn toàn `DESIGN.md` (Đã chốt bởi người dùng):** Tài liệu thiết kế Astryx này chính thức thay thế các ràng buộc thị giác cũ trong `DESIGN.md` (không còn khóa cứng mã màu nền `#111317`/`#F6F8FB`, không còn cấm `box-shadow` trên thẻ tĩnh hay cấm `font-weight: 700`). Ở Giai đoạn 5, cập nhật hoặc thay thế `DESIGN.md` để phản ánh hệ thống Astryx + `qsystem` theme và dọn các test khẳng định mã màu nền cũ (`route-boundaries.spec.tsx`, `e2e/*`).
- **Cơ sở kế thừa (Quyết định đề xuất của kỹ sư):** Dùng `@astryxdesign/theme-stone` làm nền (tông xám đá slate ấm, giàu chiều sâu và ít gây chói khi làm việc nhiều giờ) đồng thời cài thêm `@astryxdesign/theme-neutral` qua `npx @astryxdesign/cli theme add` để có sẵn lựa chọn tối giản trong trang `/account`.
- **File nguồn theme:** `apps/web/src/themes/qsystem.ts`, định nghĩa bằng `defineTheme({ name: 'qsystem', extends: stoneTheme, ... })`:
  - **Bản sắc màu thương hiệu QTS:** Sử dụng API bảng màu (`themePalette` / `color`) của Astryx với màu hạt giống nhấn **Sapphire-Navy QTS** (`['#2C568F', '#618DC9']` cho `[sáng, tối]`), giúp Astryx tự động sinh đồng bộ `--color-accent`, `--color-on-accent` (đảm bảo độ tương phản WCAG), `--color-accent-muted`, `--color-focus-ring`, và dải màu trạng thái (`success`, `warning`, `danger`, `info`) hài hòa trên nền đá slate ấm.
  - **Bề mặt dịu mắt dài giờ & Elevation chuẩn Astryx:** Để hệ bề mặt và thang đổ bóng (`elevation`) chuẩn của Astryx + nền `stone` phân cấp rõ ràng giữa nền canvas, bề mặt thẻ (`Card`), thanh điều hướng (`SideNav`/`TopNav`) và lớp nổi (`Dialog`/`Drawer`).
  - **Kiểu chữ tối ưu tiếng Việt (kèm `weight: 700`):** Khai báo `typography` trỏ về các biến `next/font/google` đã nạp đủ tập ký tự `vietnamese` và bổ sung trọng số **`700`** trong `apps/web/src/app/layout.tsx` (`weight: ['400', '500', '600', '700']`) để chữ đậm tiếng Việt trên các component Astryx hiển thị sắc nét (không bị trình duyệt giả lập faux-bold):
    - `heading`: `var(--qs-font-display)` (`Be Vietnam Pro`, fallback hệ thống) — sắc nét, hiện đại, dấu tiếng Việt cân đối.
    - `body`: `var(--qs-font-sans)` (`IBM Plex Sans`, fallback hệ thống) — đọc dữ liệu bảng và văn bản dài cực kỳ rõ.
    - `code`: `var(--qs-font-mono)` (`IBM Plex Mono`, fallback monospace) — đồng đều chiều rộng cho mã nhân viên, số liệu KPI, giờ chấm công.
  - **Chi tiết khẳng định thương hiệu:** Tinh chỉnh có kiểm soát trong `components` của `defineTheme` (bo góc cân đối chuyên nghiệp, viền focus sắc nét, phân cấp mật độ bảng/thẻ hợp lý cho dashboard doanh nghiệp) và `motion` mượt mà, tôn trọng `prefers-reduced-motion`.
- **Biên dịch tĩnh (SSR-safe):** Chạy `npx @astryxdesign/cli theme build ./src/themes/qsystem.ts` tạo `qsystem.js` (`__built: true`), `qsystem.css`, `qsystem.d.ts`. Nhập đồng bộ `qsystemTheme` + `qsystem.css` tại bộ quản lý theme `apps/web/src/lib/theme.tsx`.
- **Chế độ màu mặc định & Vị trí chuyển đổi (Đã chốt bởi người dùng):**
  - Mặc định khi người dùng chưa thiết lập: giữ **`dark` (Tối)** như hiện tại (khớp `test/theme.spec.tsx`), đồng thời hỗ trợ chuyển linh hoạt **`Sáng` / `Tối` / `Theo hệ thống`** và chuyển preset theme (**`QSystem`** / **`Stone`** / **`Neutral`**).
  - **Không đặt nút chuyển Sáng/Tối trên thanh `TopNav`** — tập trung bộ chọn Chế độ màu và Chủ đề Astryx trong trang Tài khoản (`/account`) để giữ thanh đầu trang gọn gàng và khớp cấu trúc shell hiện tại (`test/app-shell.spec.tsx`); cập nhật lại `e2e/console-ui.spec.ts` cho nhất quán theo `/account`.
  - Bọc root bằng `<Theme theme={activeTheme} mode={mode}>` (truyền đúng `'light' | 'dark' | 'system'`), đồng bộ `document.documentElement.dataset.theme`, `<meta name="color-scheme">`, `localStorage` (`qsystem-theme`, `qsystem-theme-preset`) và sự kiện `storage` giữa các tab.
  - Cập nhật `THEME_SCRIPT` chạy trước lần vẽ đầu tiên trong `layout.tsx` để đặt `data-theme` phù hợp với Astryx ngay từ SSR paint đầu tiên.

### 5.2. Bản địa hóa tiếng Việt (`InternationalizationProvider`)

- Tạo `apps/web/src/lib/astryx-vi.ts` cung cấp gói bản dịch tiếng Việt cho các khóa chuỗi nội bộ của `@astryxdesign/core` (nút đóng hộp thoại, tìm kiếm rỗng, bộ lọc bảng, thứ/tháng lịch, phân trang, nút hủy/xác nhận).
- Bọc toàn bộ ứng dụng trong `<InternationalizationProvider locale="vi-VN" messages={{ 'vi-VN': viMessages }}>` ngay dưới `<Theme>` tại `apps/web/src/lib/theme.tsx`.

### 5.3. Thành phần dùng chung nội bộ trong `apps/web/src/components/ui/` (Thay thế `@qsystem/ui`)

Không giữ lại bất kỳ file nào của `packages/ui`. Những thành phần đặc thù nghiệp vụ QSystem (không có 1:1 trong core) được xây dựng gọn nhẹ trực tiếp trong `apps/web/src/components/ui/` hoàn toàn từ primitive `@astryxdesign/core/*` + `stylex.create()`:
- `ToastHost.tsx`: Giữ nguyên API mệnh lệnh `toast.success / error / info / warning` cho các màn hình nghiệp vụ, nhưng render hoàn toàn bằng hệ thống `Toast` của Astryx (hỗ trợ `ariaNotify`, không bị `inert` chặn khi mở Dialog).
- `PageState.tsx`: Thay thế `StateRegion` / `LoadingSkeleton` / `EmptyState` / `ErrorState` cũ bằng `Skeleton`, `Banner`, `Card`, `Button` của Astryx theo chuẩn trạng thái rỗng/lỗi/đang tải.
- `KpiGrid.tsx` / `PageHeader.tsx`: Khối đầu trang (tiêu đề, mô tả, breadcrumbs, cụm hành động) và hàng thẻ KPI (theo mẫu `dashboard-scorecard` của Astryx) dùng `Card`, `Badge`, `HStack`/`VStack` + StyleX tokens.
- `ConfirmDialog.tsx`: Bọc mỏng `AlertDialog` của Astryx với nhãn tiếng Việt chuẩn cho mọi tác vụ xóa/hủy phá hủy.
- `DetailDrawer.tsx` *(Quyết định của kỹ sư — bảo toàn luồng thao tác máy tính)*: Thành phần hai chế độ dựng trên Astryx: trên màn hình rộng (`>= 1280px`) hiển thị dạng **khung chia đôi nội tuyến không chặn nền** (`role="region"`, `390px`, dựng bằng `Card` / `LayoutPanel` + StyleX) để người vận hành quét và chọn dòng liên tục trong bảng QHRM/QCRM/QTask; trên màn hình dưới `1280px` tự động chuyển sang `Drawer` (hoặc `BottomSheet` trên di động) dạng modal `role="dialog"`.

### 5.4. Ánh xạ toàn bộ 12 tuyến trang sang Astryx Templates & Components

Nguyên tắc bất biến: **giữ nguyên 100% đường dẫn URL, query params và chế độ xem nghiệp vụ hiện có** (không đổi đường dẫn `/` sang `/tasks` và không tự ý thêm luồng kéo-thả mới ngoài phạm vi hiện tại).

| Khu vực / Tuyến | Template Astryx tham chiếu | Thành phần Astryx chính | Giữ nguyên logic & hành vi hiện có |
| :--- | :--- | :--- | :--- |
| **Khung ứng dụng** (`AppWorkspaceShell`, `AppLauncher`, `GlobalCommandHost`) | `shell-nav` / `AppShellTopNavWithSideNav` | `AppShell`, `TopNav`, `SideNav`, `CommandPalette`, `Popover`/`Dialog`, `DropdownMenu`, `Avatar`, `Badge`, `IconButton`, `Button` | Giữ trọn `AppLauncher` (tìm phân hệ con tiếng Việt không dấu, lọc RBAC, ghim yêu thích `localStorage`) dựng lại bằng Astryx trong `TopNav`, nút `+ Giao việc mới`, bộ chọn workspace ở sidebar, contextual sidebar theo route, `⌘K/Ctrl+K`, đăng xuất xóa cache & cookie, skip link |
| **`/login`** | `login-split` | `Card`, `TextInput`, `Button`, `Banner`, `Dialog`, `VStack`/`HStack` | Nửa trái trưng bày thương hiệu QSystem + thông điệp vận hành; nửa phải form đăng nhập, hộp thoại quên mật khẩu, lỗi tiếng Việt & `autoComplete` |
| **`/`** (`QTaskWorkspace` — Tất cả công việc & `/?muc=tong-quan` — `QTaskOverview`) | `table-filter`, `dashboard-scorecard`, `work-item-detail` | `TabList`, `Table`, `Card`, `DetailDrawer`, `Dialog`, `AlertDialog`, `Selector`, `TextInput`, `TextArea`, `DatePicker`/`Calendar`, `Badge`, `MoreMenu` | Giữ đúng hành vi hiện tại: mặc định là **Tất cả công việc** (chuyển đổi Bảng / Thẻ, bộ lọc, ngăn chi tiết công việc, polling 30s tự dừng khi mở modal/drawer); khi `?muc=tong-quan` hiển thị `QTaskOverview` theo mẫu `dashboard-scorecard` |
| **`/tasks`** (`MyTasksView` — Công việc của tôi) | `table-filter`, `work-item-detail` | `Card`, `Table`, `DetailDrawer`, `Dialog`, `Selector`, `Badge`, `Button`, `MoreMenu` | Giữ đúng luồng **Công việc của tôi**: thẻ thống kê nhanh, danh sách việc được giao, lọc ưu tiên/trạng thái, tạo việc mới & xem chi tiết |
| **`/projects`** (`ProjectsView`) | `dashboard-progress`, `library` | `Card`, `ProgressBar`/`Badge`, `TabList`, `Dialog`, `TextInput`, `Button` | Danh sách dự án, tiến độ hoàn thành, lọc trạng thái và tạo dự án |
| **`/calendar`** (`QTaskCalendarView`) | `Calendar` + lịch tác vụ | `Calendar`, `Card`, `Badge`, `DetailDrawer`, `Button`, `Selector` | Xem lịch công việc theo ngày/tháng, chọn ngày xem chi tiết công việc |
| **`/analytics`** (`QTaskAnalyticsView`) | `dashboard-comparison` | `Card`, `Badge`, `Table`, `Selector`, `ProgressBar` | Thẻ so sánh kỳ, phân bổ tiến độ theo trạng thái/nhóm, bộ lọc kỳ |
| **`/org`** (`QhrmOverview`, `QhrmDirectory`, `QhrmAttendance`, `QhrmLeave`, `CreateUserModal`, `CreateLeaveModal`) | `dashboard-scorecard`, `table-page`, `table-filter` | `TabList`, `Table`, `Card`, `DetailDrawer`, `Dialog`, `Selector`, `TextInput`, `TextArea`, `DatePicker`, `Avatar`, `Badge`, `MoreMenu`, `Banner` | Điều hướng qua `?muc=` (`tong-quan`, `phong-ban`, `cham-cong`, `nghi-phep`), cổng quyền `DIRECTOR`/`MANAGER` cho nút `+ Thêm nhân sự`, luồng chấm công vào/ra ca & duyệt đơn nghỉ phép |
| **`/crm`** (`CrmOverviewView`, `CrmCustomersView`, `CrmContactsView`, `CrmOpportunitiesView`, `CrmReportsView`, `CrmRowMenu`) | `dashboard`, `table-filter` | `TabList`, `Table`, `Card`, `DetailDrawer`, `Dialog`, `AlertDialog`, `Selector`, `TextInput`, `MoreMenu`, `Badge` | Giữ nguyên kiến trúc tab giai đoạn & bảng lọc cho Tổng quan, Khách hàng, Liên hệ, Cơ hội bán hàng & Báo cáo CRM cùng ngăn chi tiết chia đôi trên desktop |
| **`/social`** (`QSocialWorkspace`) | `library` + bảng tin nội bộ | `Card`, `TabList`, `Avatar`, `Badge`, `TextArea`, `Button`, `MoreMenu`, `Dialog`, `Banner` | Kênh nội bộ, tab Bảng tin / Đang theo dõi / Đã lưu, khung soạn bài, thả cảm xúc, bình luận (giữ an toàn IME tiếng Việt) |
| **`/files`** (`files/page.tsx`) | `file-explorer` | `Breadcrumbs`, `TabList`, `Table`, `Card`, `Dialog`, `AlertDialog`, `MoreMenu`, `TextInput`, `Badge` | Cây thư mục, chuyển chế độ danh sách/lưới, thanh tìm kiếm `<search>`, hộp thoại tạo thư mục / tải lên / chia sẻ / đổi tên / xác nhận xóa đúng luồng hiện có |
| **`/notifications`** (`notifications/page.tsx`) | `table-inbox` / `incident-console` | `TabList`, `Card`, `ListItem`, `Badge`, `Button`, `MoreMenu`, `Banner` | Lọc thông báo chưa đọc/tất cả, đánh dấu đã đọc đơn lẻ & hàng loạt, giữ trạng thái retry an toàn |
| **`/account`** (`account/page.tsx`) | `settings-sidebar` / `settings` | `Card`, `TabList`, `TextInput`, `RadioList`/`SegmentedControl`, `Switch`, `Button`, `Banner`, `Avatar` | Cập nhật hồ sơ, đổi mật khẩu (fail-closed), chọn **Chế độ màu** (`Sáng` / `Tối` / `Theo hệ thống`) và **Chủ đề Astryx** (`QSystem` / `Stone` / `Neutral`) |
| **Biên lỗi & Tải** (`error.tsx`, `global-error.tsx`, `not-found.tsx`, `loading.tsx`) | `blank` / `Center` | `Center`, `Card`, `Banner`, `Button`, `Skeleton` | Giữ nguyên ranh giới lỗi Next.js App Router và thông điệp tiếng Việt thân thiện |

---

## 6. Lộ trình triển khai cuốn chiếu & Cổng xác minh

Tuân thủ quy trình chính thức của Astryx (`migration-setup` → `component-migration` → `migration-verification`):

1. **Giai đoạn 0 — Nền tảng, React 19, StyleX Compiler & Theme `qsystem`**:
   - Nâng cấp `react` / `react-dom` / `@types/react` / `@types/react-dom` lên React 19 trong `apps/web`.
   - Cài `@astryxdesign/core`, `@astryxdesign/cli`, `@astryxdesign/theme-stone`, `@astryxdesign/theme-neutral`, `@stylexjs/stylex`, `@stylexswc/nextjs-plugin`, `@stylexjs/unplugin`.
   - Chạy `npx @astryxdesign/cli init --all` (tạo tài liệu hướng dẫn chuẩn Astryx) và `theme add stone`, `theme add neutral`.
   - Cấu hình `next.config.mjs`, `vitest.config.ts`, `test/setup.ts` (jsdom shims), `layers.css`, `globals.css`.
   - Xây dựng và biên dịch `src/themes/qsystem.ts` → `qsystem.{js,css,d.ts}`, tích hợp `ThemeProvider` + `InternationalizationProvider` + `ToastHost`.
   - Chạy **Foundation Smoke Test** kiểm chứng `getComputedStyle(button).paddingInline !== '0px'` ở cả chế độ Sáng và Tối, xác nhận `next build` và `vitest` chạy xanh với `stylex.create()`.
2. **Giai đoạn 1 — Khung vỏ (`AppShell`), Tìm kiếm toàn cục & `/login`**:
   - Chuyển `AppWorkspaceShell`, `AppLauncher`, `GlobalCommandHost` sang `AppShell`, `TopNav`, `SideNav`, `CommandPalette`.
   - Chuyển `/login` sang mẫu `login-split`.
   - Xác minh điều hướng bàn phím, responsive mobile drawer, đăng nhập/đăng xuất và chụp ảnh kiểm tra Sáng/Tối.
3. **Giai đoạn 2 — Không gian làm việc & Phân hệ `QTask`**:
   - Chuyển `/`, `/tasks`, `/projects`, `/calendar`, `/analytics` sang Astryx + StyleX; gỡ bỏ `qtask.css`.
4. **Giai đoạn 3 — Các phân hệ doanh nghiệp (`QHRM`, `QCRM`, `QSocial`)**:
   - Chuyển `/org`, `/crm`, `/social` sang Astryx + StyleX; gỡ bỏ `qhrm.css`, `qcrm.css`, `qsocial.css`.
5. **Giai đoạn 4 — Các tuyến tiện ích & Biên trạng thái**:
   - Chuyển `/files`, `/notifications`, `/account`, `error.tsx`, `global-error.tsx`, `not-found.tsx`, `loading.tsx`; gỡ bỏ `files.css`, `notifications.css`, `account.css`, `login.css`, `shell.css`, `palette.css`.
6. **Giai đoạn 5 — Gỡ bỏ hoàn toàn `@qsystem/ui`, Cập nhật `DESIGN.md` & E2E, Kiểm thử toàn diện**:
   - Xóa `qsystem-packages/packages/ui`, gỡ bỏ tầng `legacy` trong `layers.css`, xóa phụ thuộc `@qsystem/ui` trong `apps/web/package.json`, `next.config.mjs`, `apps/web/Dockerfile` và job `ui` trong `.github/workflows/ci.yml`; cập nhật `pnpm-lock.yaml` và thay thế nội dung `DESIGN.md` sang chuẩn Astryx + `qsystem` theme.
   - Cập nhật toàn bộ bộ test Vitest (`apps/web/test/*`) và **Playwright E2E** (`apps/web/e2e/*`) sang kiểm tra theo `role` / nhãn truy cập và token Astryx thay vì class `.qs-*`/`.qsc-*` hoặc mã màu RGB cũ (đồng bộ `e2e/console-ui.spec.ts` chuyển đổi theme qua `/account`).
   - Xác minh cuối: `pnpm --filter web typecheck`, `pnpm --filter web test`, `pnpm --filter web build`, `grep` kiểm tra sạch bóng `@qsystem/ui` / `.qs-` / `.qx-` / mã màu cứng, và kiểm tra trực quan trình duyệt ở cả Sáng & Tối.

---

## 7. Phần để ngỏ cho người lập kế hoạch & triển khai (Left to the Builder)

- Tra cứu chính xác tên prop, đường dẫn subpath import (`@astryxdesign/core/<Component>`) và mẫu skeleton qua `npx @astryxdesign/cli component <Name>` và `npx @astryxdesign/cli template <id> --skeleton` trước khi viết từng màn hình.
- Quyết định cấu trúc tổ chức file StyleX (cùng file component hay tách `*.styles.ts` cho màn hình lớn) sao cho gọn và dễ bảo trì.
- Xây dựng đầy đủ ánh xạ khóa thông điệp trong `apps/web/src/lib/astryx-vi.ts` dựa trên catalog gốc `@astryxdesign/core/locales/` sau khi cài gói.
- Cân chỉnh các mốc responsive và chi tiết mật độ bảng dữ liệu theo chuẩn `is-my-code-good` của Astryx.
