import type * as React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import FilesPage from '../src/app/(workspace)/files/page';
import { ToastRegion, dismissToast } from '../src/components/ui';
import { ThemeProvider } from '../src/lib/theme';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('../src/lib/api/client', () => ({ apiFetch, ApiError: class extends Error {} }));

function renderFilesPage(ui: React.ReactElement = <FilesPage />) {
  return render(
    <ThemeProvider>
      {ui}
      <ToastRegion position="bottom-right" />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  apiFetch.mockReset();
  dismissToast();
});

it('distinguishes pending, failed, and successfully empty lists', async () => {
  const { promise, reject } = Promise.withResolvers<never>();
  apiFetch.mockImplementationOnce(() => promise).mockResolvedValueOnce([]);
  renderFilesPage();
  expect(screen.getByRole('status', { name: 'Đang tải danh sách tệp' })).toBeInTheDocument();
  expect(screen.queryByText('Chưa có tệp nào')).toBeNull();
  reject(new Error('offline'));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByText('Chưa có tệp nào')).toBeInTheDocument();
});

it('keeps a completed upload when an older list response arrives and deduplicates file opening', async () => {
  const listDeferred = Promise.withResolvers<unknown[]>();
  const openDeferred = Promise.withResolvers<unknown>();
  apiFetch
    .mockImplementationOnce(() => listDeferred.promise)
    .mockResolvedValueOnce({ fileId: 'new', uploadUrl: '/upload-fixture' })
    .mockImplementationOnce(() => openDeferred.promise);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  const user = userEvent.setup();
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  renderFilesPage();
  const fileInput = screen.getByLabelText('Chọn tệp để tải lên') as HTMLInputElement;
  expect(fileInput.tabIndex).toBe(-1);
  await user.upload(
    fileInput,
    new File(['data'], 'Báo cáo mới.pdf', { type: 'application/pdf' }),
  );
  expect(await screen.findByText('Báo cáo mới.pdf')).toBeInTheDocument();
  await act(async () => listDeferred.resolve([{ id: 'old', key: 'uploads/Tài liệu cũ.pdf' }]));
  expect(screen.getByText('Báo cáo mới.pdf')).toBeInTheDocument();
  expect(screen.getByText('Tài liệu cũ.pdf')).toBeInTheDocument();
  const button = screen.getAllByRole('button', { name: 'Mở tệp' })[0];
  await user.dblClick(button);
  expect(apiFetch.mock.calls.filter((call) => call[0] === '/api/files/new')).toHaveLength(1);
  expect(button).toHaveAttribute('aria-disabled', 'true');
  await act(async () => openDeferred.resolve({ id: 'new', url: '/download-fixture' }));
  expect(open).toHaveBeenCalledOnce();
  open.mockRestore();
  vi.unstubAllGlobals();
});

it('supports creating a folder and deleting a file via ConfirmDialog', async () => {
  apiFetch
    .mockResolvedValueOnce([{ id: 'f-1', key: 'uploads/Quy trình Q4.pdf' }])
    .mockResolvedValueOnce({ ok: true });
  const user = userEvent.setup();
  renderFilesPage();
  expect(await screen.findByText('Quy trình Q4.pdf')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Tạo thư mục' }));
  const folderInput = await screen.findByLabelText(/Tên thư mục/);
  await user.type(folderInput, 'Tài liệu vận hành');
  await user.click(screen.getAllByRole('button', { name: 'Tạo thư mục' }).at(-1)!);
  expect(await screen.findByText('Tài liệu vận hành')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Tùy chọn cho Quy trình Q4.pdf' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Xóa' }));
  expect(await screen.findByRole('heading', { name: 'Xóa tài liệu' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Xóa tài liệu' }));
  expect(await screen.findByText('Chưa có tệp nào')).toBeInTheDocument();
});

it('calculates real storage usage and folder counts without fake hardcoded metrics', async () => {
  apiFetch.mockResolvedValueOnce([
    {
      id: 'f-real-1',
      key: 'uploads/Bao-cao.pdf',
      size: 2048,
      uploaderName: 'Nguyễn Minh Tuấn',
      createdAt: new Date().toISOString(),
    },
  ]);

  renderFilesPage();
  expect(await screen.findByText('Bao-cao.pdf')).toBeInTheDocument();
  expect(screen.getByText('Nguyễn Minh Tuấn')).toBeInTheDocument();
  expect(screen.getByText(/1 tệp · Dung lượng sử dụng 2 KB \/ 10 GB/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '<1% dung lượng' })).toBeInTheDocument();
  expect(document.body.textContent ?? '').not.toContain('1,8 / 10 GB');
  expect(document.body.textContent ?? '').not.toContain('Minh Khôi');
});
