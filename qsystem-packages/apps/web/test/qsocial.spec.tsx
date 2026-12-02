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

const mockRouterReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => currentSearchParams,
  useRouter: () => ({ replace: mockRouterReplace, push: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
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
      if (url.endsWith('/react') && init?.method === 'POST') {
        const postId = url.split('/')[4];
        const body = JSON.parse(String(init.body)) as { type: SocialPostItem['myReaction'] };
        const target = store.find((p) => p.id === postId);
        if (!target) return json(404, { code: 'NOT_FOUND', message: 'missing' });
        const nextReaction = target.myReaction === body.type ? null : body.type;
        const delta = (nextReaction ? 1 : 0) - (target.myReaction ? 1 : 0);
        const updated: SocialPostItem = {
          ...target,
          likedByMe: nextReaction !== null,
          myReaction: nextReaction,
          likeCount: Math.max(0, target.likeCount + delta),
          reactionCounts: nextReaction ? { [nextReaction]: Math.max(1, target.likeCount + delta) } : {},
        };
        store = store.map((p) => (p.id === postId ? updated : p));
        return json(200, { ok: true, liked: nextReaction !== null, reaction: nextReaction, post: updated });
      }
      if (url.endsWith('/comments') && init?.method === 'POST') {
        const postId = url.split('/')[4];
        const body = JSON.parse(String(init.body));
        const target = store.find((p) => p.id === postId);
        if (!target) return json(404, { code: 'NOT_FOUND', message: 'missing' });
        const comment = {
          id: `c-${target.comments.length + 1}`,
          postId,
          parentId: body.parentId ?? null,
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
      if (url === '/api/social/trash') {
        return json(200, { items: [], total: 0 });
      }
      if (url === '/api/social/hashtags') {
        return json(200, []);
      }
      if (url === '/api/social/following') {
        return json(200, []);
      }
      if (url === '/api/social/friends') {
        return json(200, { friends: [], incomingRequests: [], outgoingRequests: [] });
      }
      if (url === '/api/social/groups' && (!init?.method || init.method === 'GET')) {
        return json(200, []);
      }
      if (url === '/api/social/groups' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        return json(201, {
          ok: true,
          group: {
            id: 'grp-1',
            name: body.name,
            description: body.description ?? null,
            privacy: body.privacy ?? 'PUBLIC',
            ownerId: 'u-1',
            ownerName: 'Nguyễn Minh Tuấn',
            departmentId: null,
            projectId: null,
            coverUrl: null,
            memberCount: 1,
            postCount: 0,
            myRole: 'ADMIN',
            myStatus: 'ACTIVE',
            createdAt: '2026-11-14T10:00:00.000Z',
          },
        });
      }
      if (url === '/api/social/albums' && (!init?.method || init.method === 'GET')) {
        return json(200, []);
      }
      if (url === '/api/social/albums' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        return json(201, {
          ok: true,
          album: {
            id: 'alb-1',
            ownerId: 'u-1',
            ownerName: 'Nguyễn Minh Tuấn',
            title: body.title,
            description: null,
            coverUrl: null,
            mediaCount: 0,
            media: [],
            createdAt: '2026-11-14T10:00:00.000Z',
            updatedAt: '2026-11-14T10:00:00.000Z',
          },
        });
      }
      if (url.startsWith('/api/social/mentions')) {
        return json(200, []);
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
    expect(
      within(feed).getByText('Thông báo lịch họp giao ban đầu tuần vào 9 giờ sáng thứ Hai.'),
    ).toBeTruthy();
    const articles = screen.getAllByRole('article');
    await user.click(within(articles[1]!).getByRole('button', { name: 'Tùy chọn bài viết' }));
    const menu = getOpenPopoverMenu();
    await user.click(within(menu).getByRole('menuitem', { name: 'Lưu bài viết' }));

    await user.click(screen.getByRole('tab', { name: 'Đã lưu' }));
    const savedSection = screen.getByRole('region', { name: 'Bài viết đã lưu' });
    expect(
      within(savedSection).getByText('Thông báo lịch họp giao ban đầu tuần vào 9 giờ sáng thứ Hai.'),
    ).toBeTruthy();
    expect(
      within(savedSection).queryByText('Đã cập nhật bộ tài liệu hướng dẫn quy trình phát hành mới.'),
    ).toBeNull();
    expect(mockRouterReplace).toHaveBeenCalledWith('/social?muc=da-luu', { scroll: false });
  });

  it(
    'cho phép đăng bài, thả cảm xúc và bình luận trực tiếp',
    async () => {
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
  },
  60_000,
  );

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
    mockRouterReplace.mockClear();
    currentSearchParams = new URLSearchParams('muc=thong-bao');
    const first = renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    await screen.findAllByRole('article');
    expect(screen.getByRole('heading', { level: 1, name: /Thông báo chung/ })).toBeTruthy();
    expect(mockRouterReplace).not.toHaveBeenCalled();
    first.unmount();

    currentSearchParams = new URLSearchParams('muc=nhom');
    const second = renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Nhóm & chủ đề' })).toBeTruthy();
    expect(mockRouterReplace).not.toHaveBeenCalled();
    second.unmount();

    currentSearchParams = new URLSearchParams('muc=da-luu');
    renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    await screen.findByText(/Chưa có bài viết đã lưu/);
    expect(screen.getByRole('heading', { level: 1, name: 'Bài viết đã lưu' })).toBeTruthy();
    expect(mockRouterReplace).not.toHaveBeenCalled();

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
  it(
    'enforces IME composition safety (isComposing and keyCode 229), MoreMenu/ConfirmDialog actions, and deferred content-visibility on index >= 3 without legacy classes',
    async () => {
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
  },
  60_000,
  );

  it('hỗ trợ chọn cảm xúc đa dạng (popover button group), bình luận lồng nhau và lọc #hashtag', async () => {
    const user = userEvent.setup();
    store = [
      {
        ...INITIAL_POSTS[0]!,
        content: 'Cập nhật tiến độ #QSystem cùng @Lan_Anh trong tuần này.',
        hashtags: ['qsystem'],
        commentCount: 1,
        comments: [
          {
            id: 'c-root-1',
            postId: 'post-1',
            parentId: null,
            authorId: 'u-2',
            authorName: 'Lan Anh',
            authorRole: 'MANAGER',
            content: 'Đã nhận thông tin từ phòng kỹ thuật.',
            createdAt: '2026-11-14T08:15:00.000Z',
          },
        ],
      },
      INITIAL_POSTS[1]!,
    ];

    renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    const articles = await screen.findAllByRole('article');
    const firstPost = articles.find((el) => el.id === 'post-1')!;

    // Reaction picker uses button group popover (no aria-haspopup / role="menu")
    const pickerTrigger = within(firstPost).getByRole('button', { name: 'Chọn cảm xúc' });
    expect(pickerTrigger.getAttribute('aria-haspopup')).toBeNull();
    await user.click(pickerTrigger);
    await user.click(within(firstPost).getByRole('button', { name: 'Yêu thích' }));
    expect(
      await within(firstPost).findByRole('button', { name: /Yêu thích · 3/ }, { timeout: 5000 }),
    ).toBeTruthy();

    // Nested reply under root comment
    await user.click(within(firstPost).getByRole('button', { name: /1 bình luận/ }));
    await user.click(within(firstPost).getByRole('button', { name: 'Trả lời' }));
    expect(within(firstPost).getByText(/Đang trả lời/)).toBeInTheDocument();
    await user.type(within(firstPost).getByPlaceholderText('Viết bình luận phản hồi'), 'Cảm ơn chị Lan Anh.');
    await user.click(within(firstPost).getByRole('button', { name: 'Gửi' }));
    const replyList = await within(firstPost).findByRole('list', { name: 'Phản hồi cho Lan Anh' });
    expect(within(replyList).getByText('Cảm ơn chị Lan Anh.')).toBeInTheDocument();

    // Hashtag filter
    await user.click(within(firstPost).getByRole('button', { name: '#QSystem' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Bỏ lọc chủ đề' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('hiển thị gallery ảnh/video với tối ưu ưu tiên tải, mở lightbox closedby="any", tab Album và tự cập nhật Chủ đề nổi bật khi xóa bài', async () => {
    const user = userEvent.setup();
    store = [
      {
        ...INITIAL_POSTS[0]!,
        content: 'Ảnh hoạt động #DuAnMoi',
        hashtags: ['duanmoi'],
        media: [
          {
            id: 'm-1',
            postId: 'post-1',
            albumId: null,
            kind: 'IMAGE',
            provider: 'LOCAL',
            url: '/api/social/media/m-1/content',
            thumbnailUrl: null,
            streamUid: null,
            fileName: 'team-1.png',
            mimeType: 'image/png',
            sizeBytes: 1024,
            width: 800,
            height: 600,
            durationSec: null,
            sortOrder: 0,
            createdAt: '2026-11-14T08:00:00.000Z',
          },
        ],
      },
      {
        ...INITIAL_POSTS[1]!,
        media: [
          {
            id: 'm-2',
            postId: 'post-2',
            albumId: null,
            kind: 'IMAGE',
            provider: 'LOCAL',
            url: '/api/social/media/m-2/content',
            thumbnailUrl: null,
            streamUid: null,
            fileName: 'team-2.png',
            mimeType: 'image/png',
            sizeBytes: 1024,
            width: 800,
            height: 600,
            durationSec: null,
            sortOrder: 0,
            createdAt: '2026-11-14T09:00:00.000Z',
          },
        ],
      },
    ];

    renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);
    await screen.findAllByRole('article');

    // First post (sorted newest first -> post-2) image gets fetchpriority="high" without lazy; second gets loading="lazy"
    const leadImg = screen.getByAltText('team-2.png');
    const lowerImg = screen.getByAltText('team-1.png');
    expect(leadImg.getAttribute('fetchpriority')).toBe('high');
    expect(leadImg.getAttribute('loading')).toBeNull();
    expect(lowerImg.getAttribute('loading')).toBe('lazy');
    expect(lowerImg.getAttribute('fetchpriority')).toBeNull();

    // Clicking image opens native <dialog closedby="any"> lightbox
    await user.click(screen.getByRole('button', { name: 'Xem team-2.png' }));
    const dialog = document.querySelector('dialog.qsocial-lightbox-dialog');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('closedby')).toBe('any');
    await user.click(screen.getByRole('button', { name: 'Đóng trình xem' }));

    // Hashtag #duanmoi appears in Chủ đề nổi bật, and disappears immediately after deleting post-1
    expect(screen.getByRole('heading', { level: 2, name: 'Chủ đề nổi bật' })).toBeInTheDocument();
    const post1 = screen.getAllByRole('article').find((el) => el.id === 'post-1')!;
    await user.click(within(post1).getByRole('button', { name: 'Tùy chọn bài viết' }));
    const menu = getOpenPopoverMenu();
    await user.click(within(menu).getByRole('menuitem', { name: 'Xóa bài viết' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa bài viết' }));
    await waitFor(() => expect(screen.queryByRole('heading', { level: 2, name: 'Chủ đề nổi bật' })).toBeNull());

    // Album tab lets user create an album
    await user.click(screen.getByRole('tab', { name: 'Album' }));
    await user.type(screen.getByPlaceholderText('Nhập tên album ảnh mới'), 'Sự kiện Quý 4');
    await user.click(screen.getByRole('button', { name: 'Tạo album' }));
    expect(await screen.findByText('Sự kiện Quý 4')).toBeInTheDocument();

    // Nhóm tab lets user create a private group
    await user.click(screen.getByRole('tab', { name: 'Nhóm' }));
    const groupNameInput = screen.getByLabelText('Tên nhóm');
    const groupForm = groupNameInput.closest('form')!;
    await user.type(groupNameInput, 'Ban Dự án Lõi');
    await user.click(within(groupForm).getByRole('button', { name: 'Nhóm công khai' }));
    expect(within(groupForm).getByRole('button', { name: 'Nhóm riêng tư' })).toBeInTheDocument();
    await user.click(within(groupForm).getByRole('button', { name: 'Tạo nhóm' }));
    expect(await screen.findByText('Ban Dự án Lõi')).toBeInTheDocument();
    expect(screen.getByText('Riêng tư')).toBeInTheDocument();
  });

  it('renders real highlighted notices from pinned/announcement posts and opens composer on ?dang-bai=1', async () => {
    currentSearchParams = new URLSearchParams('dang-bai=1');
    renderWithTheme(<QSocialWorkspace me={me('DIRECTOR')} />);

    await screen.findAllByRole('article');

    // Hardcoded fake notices must never appear
    expect(screen.queryByText('Lịch họp toàn công ty')).toBeNull();
    expect(screen.queryByText('Cập nhật chính sách nghỉ phép')).toBeNull();

    // Real pinned/announcement post appears in Thông báo nổi bật
    const noticesSection = screen.getByRole('heading', { level: 2, name: 'Thông báo nổi bật' }).closest('section')!;
    expect(within(noticesSection).getByText(/Phạm Bảo Châu/)).toBeInTheDocument();

    // ?dang-bai=1 automatically opens the post composer
    expect(screen.getByRole('textbox', { name: /Nội dung bài viết/i })).toBeInTheDocument();
  });
});
