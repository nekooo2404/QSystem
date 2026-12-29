import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  ActionMenu,
  MotionProvider,
  ScopeBanner,
  SegmentedControl,
  Sheet,
  StatusBadge,
} from '../src/components/ui';

describe('Apple HIG UI Primitives', () => {
  it('renders StatusBadge with semantic tone class', () => {
    const { container } = render(<StatusBadge tone="info">Đồng bộ từ SSO</StatusBadge>);
    expect(screen.getByText('Đồng bộ từ SSO')).toBeInTheDocument();
    expect(container.querySelector('.qts-status-badge--info')).not.toBeNull();
  });

  it('renders ScopeBanner with status role and label', () => {
    render(<ScopeBanner label="Khối Kỹ thuật · 14 nhân sự" />);
    expect(screen.getByRole('status')).toHaveTextContent('Khối Kỹ thuật · 14 nhân sự');
  });

  it('switches active option in SegmentedControl and notifies onChange', () => {
    const onChange = vi.fn();
    render(
      <MotionProvider>
        <SegmentedControl
          ariaLabel="Chế độ xem"
          value="all"
          onChange={onChange}
          options={[
            { id: 'all', label: 'Tất cả', count: 12 },
            { id: 'mine', label: 'Của tôi', count: 4 },
          ]}
        />
      </MotionProvider>,
    );

    const mineTab = screen.getByRole('tab', { name: /Của tôi/i });
    expect(mineTab).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(mineTab);
    expect(onChange).toHaveBeenCalledWith('mine');
  });

  it('opens ActionMenu popover, selects an item, and closes', () => {
    const onEdit = vi.fn();
    render(
      <MotionProvider>
        <ActionMenu
          ariaLabel="Thao tác nhân sự"
          items={[
            { id: 'edit', label: 'Chỉnh sửa', onSelect: onEdit },
            { id: 'delete', label: 'Xóa', danger: true, onSelect: vi.fn() },
          ]}
        />
      </MotionProvider>,
    );

    const trigger = screen.getByRole('button', { name: 'Thao tác nhân sự' });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const editItem = screen.getByRole('menuitem', { name: 'Chỉnh sửa' });
    fireEvent.click(editItem);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders Sheet when open and closes on Escape or close button', () => {
    const onClose = vi.fn();
    render(
      <MotionProvider>
        <Sheet open={true} onClose={onClose} title="Chi tiết công việc" subtitle="QT-101">
          <div>Nội dung chi tiết</div>
        </Sheet>
      </MotionProvider>,
    );

    expect(screen.getByRole('dialog', { name: 'Chi tiết công việc' })).toBeInTheDocument();
    expect(screen.getByText('Nội dung chi tiết')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
