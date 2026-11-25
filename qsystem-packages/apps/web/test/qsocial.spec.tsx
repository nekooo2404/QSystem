import fs from 'node:fs';
import path from 'node:path';
import type * as React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@qsystem/contracts';
import { QSocialWorkspace } from '../src/components/qsocial/QSocialWorkspace';
import { ToastRegion, dismissToast } from '../src/components/ui';
import type { SocialPostItem } from '../src/lib/adapters/social.adapter';
import { ThemeProvider } from '../src/lib/theme';

let currentSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useSearchParams: () => currentSearchParams,
}));

const FORBIDDEN =
  /\b(4W|WHO|PENDING|SENT|FAILED|DEAD|Presign|Audit trail|DIRECTOR|MANAGER|EMPLOYEE|ANNOUNCEMENT|SHARING|KUDOS|QUESTION|QTS PEOPLE|Better together|12 online)\b/;

const me = (role: MeResponse['role']): MeResponse => ({
  id: 'u-1',
  email: 'minhtuan@qsystem.vn',
  name: 'Nguyễn Minh Tuấn',
  role,
  departmentId: 'd-1',
  managedDepartmentIds: role === 'MANAGER' ? ['d-1'] : [],
});

const INITIAL_POSTS: SocialPostItem[] = [
  {
    id: 'post-1',
    authorId: 'u-0',
    authorName: 'Phạm Bảo Châu',
    authorRole: 'DIRECTOR',
    departmentId: 'd-1',
    departmentName: 'Phòng Kỹ thuật',
    category: 'ANNOUNCEMENT',
    content: 'Thông báo lịch họp giao ban đầu tuần vào 9 giờ sáng thứ Hai.',
    pinned: true,
    likeCount: 2,
    likedByMe: false,
    commentCount: 0,
    comments: [],
    createdAt: '2026-11-14T08:00:00.000Z',
    updatedAt: '2026-11-14T08:00:00.000Z',
  },
  {
    id: 'post-2',
    authorId: 'u-1',
    authorName: 'Nguyễn Minh Tuấn',
    authorRole: 'EMPLOYEE',
    departmentId: 'd-2',
    departmentName: 'Phòng Sản phẩm',
    category: 'SHARING',
    content: 'Đã cập nhật bộ tài liệu hướng dẫn quy trình phát hành mới.',
    pinned: false,
    likeCount: 0,
    likedByMe: false,
    commentCount: 0,
    comments: [],
    createdAt: '2026-11-14T09:00:00.000Z',
    updatedAt: '2026-11-14T09:00:00.000Z',
  },
];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithTheme(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      {ui}
      <ToastRegion position="bottom-right" />
    </ThemeProvider>,
  );
}

function getFeedContainer(): HTMLElement {
  return screen.getByRole('region', { name: 'Bảng tin' });
}

function getOpenPopoverMenu(): HTMLElement {
  const menu = document.querySelector<HTMLElement>(
    '[data-astryx-layer-root][data-popover-open="true"]',
  );
  if (!menu) throw new Error('Expected open Astryx MoreMenu popover in DOM');
  return menu;
}

let fail = false;
let store: SocialPostItem[] = [];

beforeEach(() => {
  fail = false;
  currentSearchParams = new URLSearchParams();
  dismissToast();
  store = INITIAL_POSTS.map((post) => ({ ...post, comments: [...post.comments] }));

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (fail) return json(500, { code: 'INTERNAL', message: 'boom' });

      if (url === '/api/social/posts' && (!init?.method || init.method === 'GET')) {
        return json(200, { items: store, total: store.length, page: 1, pageSize: 20 });
      }
      if (url === '/api/social/posts' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        const created: SocialPostItem = {
          id: `post-${store.length + 1}`,
          authorId: 'u-1',
          authorName: 'Nguyễn Minh Tuấn',
          authorRole: 'DIRECTOR',
          departmentId: body.departmentId ?? null,
          departmentName: null,
          category: body.category ?? 'SHARING',
          content: body.content,
          pinned: Boolean(body.pinned),
          likeCount: 0,
          likedByMe: false,
          commentCount: 0,
          comments: [],
          createdAt: '2026-11-14T10:00:00.000Z',
          updatedAt: '2026-11-14T10:00:00.000Z',
        };
        store = [created, ...store];
        return json(201, { ok: true, post: created });
      }
      if (url.endsWith('/like') && init?.method === 'POST') {
        const postId = url.split('/')[4];
        const target = store.find((p) => p.id === postId);
        if (!target) return json(404, { code: 'NOT_FOUND', message: 'missing' });
        const liked = !target.likedByMe;
        const updated: SocialPostItem = {
          ...target,
          likedByMe: liked,
          likeCount: liked ? target.likeCount + 1 : Math.max(0, target.likeCount - 1),
        };
        store = store.map((p) => (p.id === postId ? updated : p));
        return json(200, { ok: true, liked, post: updated });
      }
      if (url.endsWith('/comments') && init?.method === 'POST') {
        const postId = url.split('/')[4];
        const body = JSON.parse(String(init.body));
        const target = store.find((p) => p.id === postId);
        if (!target) return json(404, { code: 'NOT_FOUND', message: 'missing' });
        const comment = {
          id: `c-${target.comments.length + 1}`,
          postId,
          authorId: 'u-1',
          authorName: 'Nguyễn Minh Tuấn',
          authorRole: 'DIRECTOR' as const,
          content: body.content,
          createdAt: '2026-11-14T10:05:00.000Z',
        };
        const updated: SocialPostItem = {
          ...target,
          commentCount: target.commentCount + 1,
          comments: [...target.comments, comment],
        };
        store = store.map((p) => (p.id === postId ? updated : p));
        return json(201, { ok: true, comment, post: updated });
      }
      if (url.startsWith('/api/social/posts/') && init?.method === 'PATCH') {
        const postId = url.split('/')[4];
        const body = JSON.parse(String(init.body));
        const target = store.find((p) => p.id === postId);
        if (!target) return json(404, { code: 'NOT_FOUND', message: 'missing' });
        const updated: SocialPostItem = {
          ...target,
          pinned: body.pinned ?? target.pinned,
        };
        store = store.map((p) => (p.id === postId ? updated : p));
        return json(200, { ok: true, post: updated });
      }
      if (url.startsWith('/api/social/posts/') && init?.method === 'DELETE') {
        const postId = url.split('/')[4];
        store = store.filter((p) => p.id !== postId);
        return json(200, { ok: true, id: postId });
      }
      return json(404, { code: 'NOT_FOUND', message: 'unknown route' });
    }),
  );
});

describe('QSocialWorkspace', () => {
  it('hiển thị bảng tin tiếng Việt sạch và không rò rỉ nhãn kỹ thuật hay khẩu hiệu tiếng Anh', async () => {
    const { container } = renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    const articles = await screen.findAllByRole('article');
    expect(articles).toHaveLength(2);
    const feed = getFeedContainer();
    expect(
      within(feed).getByText('Thông báo lịch họp giao ban đầu tuần vào 9 giờ sáng thứ Hai.'),
    ).toBeTruthy();
    expect(
      within(feed).getByText('Đã cập nhật bộ tài liệu hướng dẫn quy trình phát hành mới.'),
    ).toBeTruthy();
    expect(within(feed).getByText('Thông báo vận hành đã ghim')).toBeTruthy();
    expect(FORBIDDEN.test(document.body.textContent ?? '')).toBe(false);
    expect((document.body.textContent ?? '').includes('!')).toBe(false);
    expect(container.querySelector('[class*="animate__"]')).toBeNull();
  });

  it('lọc bài viết theo kênh chủ đề, tab Đã lưu và chế độ xem', async () => {
    const user = userEvent.setup();
    renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    await screen.findAllByRole('article');
    const feed = getFeedContainer();

    const nav = screen.getByRole('navigation', { name: 'Kênh nội bộ' });
    await user.click(within(nav).getByRole('button', { name: /Chia sẻ kinh nghiệm/ }));
    expect(
      within(feed).queryByText('Thông báo lịch họp giao ban đầu tuần vào 9 giờ sáng thứ Hai.'),
    ).toBeNull();
    expect(
      within(feed).getByText('Đã cập nhật bộ tài liệu hướng dẫn quy trình phát hành mới.'),
    ).toBeTruthy();

    await user.click(within(nav).getByRole('button', { name: /Thông báo chung/ }));
    expect(
      within(feed).queryByText('Đã cập nhật bộ tài liệu hướng dẫn quy trình phát hành mới.'),
    ).toBeNull();
    expect(
      within(feed).getByText('Thông báo lịch họp giao ban đầu tuần vào 9 giờ sáng thứ Hai.'),
    ).toBeTruthy();

    await user.click(within(nav).getByRole('button', { name: /Toàn công ty/ }));
    const articles = screen.getAllByRole('article');
    await user.click(within(articles[1]!).getByRole('button', { name: 'Tùy chọn bài viết' }));
    const menu = getOpenPopoverMenu();
    await user.click(within(menu).getByRole('menuitem', { name: 'Lưu bài viết' }));

    await user.click(screen.getByRole('tab', { name: 'Đã lưu' }));
    expect(
      within(feed).getByText('Thông báo lịch họp giao ban đầu tuần vào 9 giờ sáng thứ Hai.'),
    ).toBeTruthy();
    expect(
      within(feed).queryByText('Đã cập nhật bộ tài liệu hướng dẫn quy trình phát hành mới.'),
    ).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'Bảng tin' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('cho phép đăng bài, thả cảm xúc và bình luận trực tiếp', async () => {
    const user = userEvent.setup();
    renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    await screen.findAllByRole('article');
    const feed = getFeedContainer();

    await user.click(screen.getByRole('button', { name: 'Tạo bài viết' }));

    // Empty submit sets aria-invalid without animate.css classes
    await user.click(screen.getByRole('button', { name: /Đăng bài/ }));
    expect(screen.getByLabelText('Nội dung bài viết').getAttribute('aria-invalid')).toBe('true');

    await user.type(
      screen.getByLabelText('Nội dung bài viết'),
      'Cảm ơn nhóm hạ tầng đã hỗ trợ nâng cấp hệ thống cuối tuần.',
    );
    expect(screen.getByLabelText('Nội dung bài viết').getAttribute('aria-invalid')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Đăng bài/ }));

    expect(
      await within(feed).findByText(
        'Cảm ơn nhóm hạ tầng đã hỗ trợ nâng cấp hệ thống cuối tuần.',
      ),
    ).toBeTruthy();

    const targetPost = screen.getAllByRole('article').find((el) => el.id === 'post-1')!;
    await user.click(within(targetPost).getByRole('button', { name: /2 lượt thích/ }));
    expect(
      await within(targetPost).findByRole('button', { name: /3 lượt thích/ }),
    ).toBeTruthy();

    await user.click(within(targetPost).getByRole('button', { name: /0 bình luận/ }));
    const commentInput = within(targetPost).getByPlaceholderText('Viết bình luận phản hồi');
    await user.type(commentInput, 'Phòng kỹ thuật đã nắm lịch họp ạ.');
    await user.click(within(targetPost).getByRole('button', { name: 'Gửi' }));

    expect(await within(targetPost).findByText('Phòng kỹ thuật đã nắm lịch họp ạ.')).toBeTruthy();
  });

  it('ẩn nút ghim và xóa bài của người khác khi tài khoản là nhân viên', async () => {
    const user = userEvent.setup();
    renderWithTheme(<QSocialWorkspace me={me('EMPLOYEE')} />);
    const articles = await screen.findAllByRole('article');
    const ownPost = articles.find((el) => el.id === 'post-2')!;
    const otherPost = articles.find((el) => el.id === 'post-1')!;

    await user.click(within(otherPost).getByRole('button', { name: 'Tùy chọn bài viết' }));
    const otherMenu = getOpenPopoverMenu();
    expect(within(otherMenu).queryByRole('menuitem', { name: /Ghim|Bỏ ghim/ })).toBeNull();
    expect(within(otherMenu).queryByRole('menuitem', { name: 'Xóa bài viết' })).toBeNull();
    await user.keyboard('{Escape}');

    await user.click(within(ownPost).getByRole('button', { name: 'Tùy chọn bài viết' }));
    const ownMenu = getOpenPopoverMenu();
    expect(within(ownMenu).queryByRole('menuitem', { name: /Ghim|Bỏ ghim/ })).toBeNull();
    expect(within(ownMenu).getByRole('menuitem', { name: 'Xóa bài viết' })).toBeTruthy();
  });

  it('hiển thị trạng thái lỗi và thử lại thành công', async () => {
    const user = userEvent.setup();
    fail = true;
    vi.stubEnv('NODE_ENV', 'production');
    vi.resetModules();

    try {
      const [{ QSocialWorkspace: ProdQSocialWorkspace }, { ToastRegion: ProdToastRegion }, { ThemeProvider: ProdThemeProvider }] =
        await Promise.all([
          import('../src/components/qsocial/QSocialWorkspace'),
          import('../src/components/ui'),
          import('../src/lib/theme'),
        ]);

      render(
        <ProdThemeProvider>
          <ProdQSocialWorkspace me={me('DIRECTOR')} />
          <ProdToastRegion position="bottom-right" />
        </ProdThemeProvider>,
      );

      expect(await screen.findByText('Không tải được bảng tin')).toBeInTheDocument();
      const retry = await screen.findByRole('button', { name: 'Thử lại' });
      fail = false;
      await user.click(retry);

      const articles = await screen.findAllByRole('article');
      expect(articles).toHaveLength(2);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it('hỗ trợ điều hướng qua tham số ?muc= và tuân thủ hệ token Astryx trong qsocial.styles.ts', async () => {
    currentSearchParams = new URLSearchParams('muc=thong-bao');
    const { unmount } = renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    await screen.findAllByRole('article');
    expect(screen.getByRole('heading', { level: 1, name: /Thông báo chung/ })).toBeTruthy();
    unmount();

    currentSearchParams = new URLSearchParams('muc=da-luu');
    renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    await screen.findByText(/Chưa có bài viết nào được lưu/);
    expect(screen.getByRole('tab', { name: 'Đã lưu' }).getAttribute('aria-selected')).toBe('true');

    const legacyCssPath = path.resolve(__dirname, '../src/components/qsocial/qsocial.css');
    expect(fs.existsSync(legacyCssPath)).toBe(false);

    const stylesPath = path.resolve(__dirname, '../src/components/qsocial/qsocial.styles.ts');
    const stylesSrc = fs.readFileSync(stylesPath, 'utf8');
    expect(stylesSrc).toContain('@astryxdesign/core/theme/tokens.stylex');
    expect(stylesSrc).not.toMatch(/--qs-|--qx-|--qso-/);
    expect(stylesSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(stylesSrc).toContain("contentVisibility: 'auto'");
    expect(stylesSrc).toContain("containIntrinsicSize: 'auto 220px'");
  });
});

describe('QSocial Astryx UI migration verification', () => {
  it('enforces IME composition safety (isComposing and keyCode 229), MoreMenu/ConfirmDialog actions, and deferred content-visibility on index >= 3 without legacy classes', async () => {
    const user = userEvent.setup();
    store = [1, 2, 3, 4, 5].map((n) => ({
      id: `post-${n}`,
      authorId: n === 2 ? 'u-1' : 'u-0',
      authorName: n === 2 ? 'Nguyễn Minh Tuấn' : 'Phạm Bảo Châu',
      authorRole: 'DIRECTOR',
      departmentId: 'd-1',
      departmentName: 'Phòng Kỹ thuật',
      category: n === 1 ? 'ANNOUNCEMENT' : 'SHARING',
      content: `Nội dung bài viết số ${n}`,
      pinned: n === 1,
      likeCount: n,
      likedByMe: false,
      commentCount: 0,
      comments: [],
      createdAt: `2026-11-14T0${n}:00:00.000Z`,
      updatedAt: `2026-11-14T0${n}:00:00.000Z`,
    }));

    const { container } = renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    const articles = await screen.findAllByRole('article');
    expect(articles).toHaveLength(5);

    // Zero legacy classes or native <select>
    expect(container.querySelector('[class*="qx-"], [class*="qs-"], [class*="qso__"]')).toBeNull();
    expect(container.querySelectorAll('select')).toHaveLength(0);

    // Valid tabpanel -> tab aria-labelledby wiring
    const tabpanel = screen.getByRole('tabpanel');
    const labelledBy = tabpanel.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)).toHaveAttribute('role', 'tab');

    // Deferred content-visibility applies ONLY to post cards index >= 3
    expect(articles[0]!.getAttribute('data-deferred')).toBeNull();
    expect(articles[1]!.getAttribute('data-deferred')).toBeNull();
    expect(articles[2]!.getAttribute('data-deferred')).toBeNull();
    expect(articles[3]!.getAttribute('data-deferred')).toBe('true');
    expect(articles[4]!.getAttribute('data-deferred')).toBe('true');

    // Open composer via Tạo bài viết, validate empty submit focus, and test IME composition guards
    await user.click(screen.getByRole('button', { name: 'Tạo bài viết' }));
    const composerInput = screen.getByLabelText('Nội dung bài viết');
    expect(composerInput).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Đăng bài' }));
    expect(composerInput.getAttribute('aria-invalid')).toBe('true');
    expect(composerInput).toHaveFocus();
    const composerForm = composerInput.closest('form')!;
    expect(within(composerForm).getByText('Vui lòng nhập nội dung trước khi đăng bài')).toBeInTheDocument();

    await user.type(composerInput, 'Bản nháp đang gõ tiếng Việt');
    expect(composerInput.getAttribute('aria-invalid')).toBeNull();

    // IME composition Enter (isComposing: true) and keyCode: 229 must NOT submit composer
    fireEvent.keyDown(composerInput, {
      key: 'Enter',
      ctrlKey: true,
      isComposing: true,
    });
    fireEvent.keyDown(composerInput, {
      key: 'Enter',
      ctrlKey: true,
      keyCode: 229,
      which: 229,
    });
    expect(screen.getAllByRole('article')).toHaveLength(5);

    // IME composition Enter (isComposing: true) and keyCode: 229 must NOT submit comment
    const firstPost = articles[0]!;
    await user.click(within(firstPost).getByRole('button', { name: /bình luận/ }));
    const commentInput = within(firstPost).getByPlaceholderText('Viết bình luận phản hồi');
    await user.type(commentInput, 'Đang gõ tổ hợp phím');

    const composingEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(composingEvent, 'isComposing', { value: true });
    commentInput.dispatchEvent(composingEvent);
    expect(composingEvent.defaultPrevented).toBe(true);
    expect(within(firstPost).queryByText('Đang gõ tổ hợp phím')).toBeNull();

    const keyCode229Event = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 229,
      bubbles: true,
      cancelable: true,
    });
    commentInput.dispatchEvent(keyCode229Event);
    expect(keyCode229Event.defaultPrevented).toBe(true);
    expect(within(firstPost).queryByText('Đang gõ tổ hợp phím')).toBeNull();

    // Normal click submit still works
    await user.click(within(firstPost).getByRole('button', { name: 'Gửi' }));
    expect(await within(firstPost).findByText('Đang gõ tổ hợp phím')).toBeInTheDocument();

    // MoreMenu keyboard open -> Escape -> reopen & ConfirmDialog delete
    const trigger = within(articles[1]!).getByRole('button', { name: 'Tùy chọn bài viết' });
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    const openedMenu = getOpenPopoverMenu();
    expect(openedMenu).toBeInTheDocument();
    await waitFor(() =>
      expect(within(openedMenu).getByRole('menuitem', { name: 'Ghim bài viết' })).toHaveFocus(),
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());

    await user.keyboard('{ArrowDown}');
    const reopenedMenu = getOpenPopoverMenu();
    await user.click(within(reopenedMenu).getByRole('menuitem', { name: 'Xóa bài viết' }));

    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa bài viết' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(4));
  });
});
