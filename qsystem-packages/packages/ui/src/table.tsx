'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  wrapperClassName?: string;
  wrapperProps?: React.HTMLAttributes<HTMLDivElement>;
}

export function Table({ children, wrapperClassName, wrapperProps, className, ...rest }: TableProps) {
  return (
    <div
      tabIndex={0}
      className={['qs-table__wrapper', wrapperClassName ?? ''].filter(Boolean).join(' ')}
      style={{ overflowX: 'auto' }}
      {...wrapperProps}
    >
      <table className={['qs-table', className ?? ''].filter(Boolean).join(' ')} {...rest}>
        {children}
      </table>
    </div>
  );
}

export function TableCaption({ children, ...rest }: React.HTMLAttributes<HTMLElement>) {
  return <caption {...rest}>{children}</caption>;
}

export function TableHeader({ children, ...rest }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead {...rest}>{children}</thead>;
}

export function TableBody({ children, ...rest }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...rest}>{children}</tbody>;
}

export const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(function TableRow({ children, onKeyDown, tabIndex, ...rest }, ref) {
  return (
    <tr ref={ref} tabIndex={tabIndex} onKeyDown={onKeyDown} {...rest}>
      {children}
    </tr>
  );
});

export function TableHead({ children, scope = 'col', ...rest }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th scope={scope} {...rest}>
      {children}
    </th>
  );
}

export function TableCell({ children, ...rest }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td {...rest}>{children}</td>;
}

export interface DataTableColumn<T> {
  id: string;
  header: React.ReactNode;
  accessor: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number;
  sortable?: boolean;
}

type SortDirection = 'ascending' | 'descending' | 'none';

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  caption?: React.ReactNode;
  sortable?: boolean;
  emptyMessage?: React.ReactNode;
  loading?: boolean;
  loadingMessage?: React.ReactNode;
  error?: React.ReactNode;
  onRowClick?: (row: T, index: number) => void;
  getRowKey?: (row: T, index: number) => React.Key;
  selectedRowKey?: React.Key;
  enableJKNavigation?: boolean;
}

// Inner controls opt out of row activation: a click on the button means the
// button, not the row.
const INTERACTIVE = 'button,a,input,select,textarea,[contenteditable]';

function isEditable(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input,select,textarea,[contenteditable]') !== null;
}

const viCollator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  return viCollator.compare(sa, sb);
}

export function DataTable<T>({
  data,
  columns,
  caption,
  sortable = false,
  emptyMessage = 'Chưa có dữ liệu',
  loading = false,
  loadingMessage = 'Đang tải dữ liệu…',
  error,
  onRowClick,
  getRowKey,
  selectedRowKey,
  enableJKNavigation = true,
}: DataTableProps<T>) {
  const [sortColumn, setSortColumn] = React.useState<string | null>(null);
  const [sortDirection, setSortDirection] = React.useState<SortDirection>('none');
  const [sortAnnouncement, setSortAnnouncement] = React.useState('');
  const [activeRowIndex, setActiveRowIndex] = React.useState(0);
  const captionId = React.useId();
  const rowRefs = React.useRef<Array<HTMLTableRowElement | null>>([]);

  if (error) {
    return (
      <div className="qs-table__wrapper" style={{ overflowX: 'auto' }}>
        <div role="alert" className="qs-table__error">
          {error}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="qs-table__wrapper" style={{ overflowX: 'auto' }}>
        <div role="status" className="qs-table__loading">
          {loadingMessage}
        </div>
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="qs-table__wrapper" style={{ overflowX: 'auto' }}>
        {caption ? (
          <Table>
            <TableCaption>{caption}</TableCaption>
          </Table>
        ) : null}
        <div role="status" className="qs-table__empty">
          {emptyMessage}
        </div>
      </div>
    );
  }

  let visible = data;
  if (sortColumn && sortDirection !== 'none') {
    const col = columns.find((c) => c.id === sortColumn);
    if (col) {
      visible = data.toSorted((ra, rb) => {
        const va = col.sortValue ? col.sortValue(ra) : col.accessor(ra);
        const vb = col.sortValue ? col.sortValue(rb) : col.accessor(rb);
        const cmp = compareValues(va, vb);
        return sortDirection === 'ascending' ? cmp : -cmp;
      });
    }
  }

  const toggleSort = (columnId: string, headerLabel: string) => {
    const nextDir: SortDirection =
      sortColumn !== columnId ? 'ascending' : sortDirection === 'ascending' ? 'descending' : 'ascending';
    setSortColumn(columnId);
    setSortDirection(nextDir);
    setSortAnnouncement(
      `Đã sắp xếp theo ${headerLabel} (${nextDir === 'ascending' ? 'tăng dần' : 'giảm dần'})`,
    );
  };

  const focusRow = (index: number) => {
    setActiveRowIndex(index);
    const el = rowRefs.current[index];
    el?.focus();
  };

  // Keep one row tabbable when the active index falls outside the visible set
  // (filtering/sorting can shrink `visible`).
  const currentFocusIndex = Math.min(activeRowIndex, Math.max(0, visible.length - 1));

  const handleRowKeyDown = (row: T, index: number) => (event: React.KeyboardEvent<HTMLTableRowElement>) => {
    // Typing Vietnamese in an inline editor must never move row focus.
    if (isEditable(event.target)) return;
    const down = event.key === 'ArrowDown' || (enableJKNavigation && event.key === 'j');
    const up = event.key === 'ArrowUp' || (enableJKNavigation && event.key === 'k');
    if (down) {
      event.preventDefault();
      focusRow(Math.min(index + 1, visible.length - 1));
    } else if (up) {
      event.preventDefault();
      focusRow(Math.max(index - 1, 0));
    } else if (onRowClick && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      onRowClick(row, index);
    }
  };

  const rowKeyAt = (row: T, index: number): React.Key =>
    getRowKey ? getRowKey(row, index) : index;

  return (
    <>
      {sortAnnouncement ? (
        <div role="status" aria-live="polite" className="qs-visually-hidden">
          {sortAnnouncement}
        </div>
      ) : null}
      <Table
        wrapperProps={
          caption ? { role: 'region', 'aria-labelledby': captionId } : undefined
        }
      >
        {caption ? <TableCaption id={captionId}>{caption}</TableCaption> : null}
        <TableHeader>
          <TableRow>
            {columns.map((col) => {
              const isSortable = sortable && col.sortable;
              const active = sortColumn === col.id ? sortDirection : 'none';
              const headerText = typeof col.header === 'string' ? col.header : col.id;
              return (
                <TableHead
                  key={col.id}
                  scope="col"
                  aria-sort={isSortable && active !== 'none' ? active : undefined}
                >
                  {isSortable ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.id, headerText)}
                      className="qs-table__sort"
                    >
                      <span>{col.header}</span>
                      {active === 'ascending' ? (
                        <ArrowUp size={16} strokeWidth={1.5} aria-hidden="true" className="qs-table__sort-icon" />
                      ) : active === 'descending' ? (
                        <ArrowDown size={16} strokeWidth={1.5} aria-hidden="true" className="qs-table__sort-icon" />
                      ) : (
                        <ArrowUpDown size={16} strokeWidth={1.5} aria-hidden="true" className="qs-table__sort-icon" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
      <TableBody>
        {visible.map((row, index) => (
          <TableRow
            key={rowKeyAt(row, index)}
            ref={(el) => {
              rowRefs.current[index] = el;
            }}
            tabIndex={index === currentFocusIndex ? 0 : -1}
            aria-selected={selectedRowKey !== undefined && selectedRowKey === rowKeyAt(row, index) ? 'true' : undefined}
            onFocus={() => setActiveRowIndex(index)}
            onKeyDown={handleRowKeyDown(row, index)}
            onClick={
              onRowClick
                ? (event) => {
                    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return;
                    onRowClick(row, index);
                  }
                : undefined
            }
            className={onRowClick ? 'is-clickable' : undefined}
          >
            {columns.map((col) => (
              <TableCell key={col.id}>
                {col.accessor(row)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
      </Table>
    </>
  );
}
