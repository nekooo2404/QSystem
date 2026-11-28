'use client';

import * as React from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import * as stylex from '@stylexjs/stylex';
import { qtaskStyles } from '../../../components/qtask/qtask.styles';
import {
  FILTER_ALL,
  STATUS_FILTER_OPTIONS,
  type TaskWorkspaceFilters,
} from '../types/task-workspace.types';

export interface SelectOption {
  value: string;
  label: string;
}

export interface TaskFilterPopoverProps {
  filters: TaskWorkspaceFilters;
  projectOptions: SelectOption[];
  assigneeOptions: SelectOption[];
  tagOptions: SelectOption[];
  blockedOptions: SelectOption[];
  onChangeFilters: (next: TaskWorkspaceFilters) => void;
  onReset: () => void;
  onClose: () => void;
}

export function TaskFilterPopover({
  filters,
  projectOptions,
  assigneeOptions,
  tagOptions,
  blockedOptions,
  onChangeFilters,
  onReset,
  onClose,
}: TaskFilterPopoverProps): React.JSX.Element {
  return (
    <div role="region" aria-label="Bộ lọc bảng công việc" {...stylex.props(qtaskStyles.filterPanel)}>
      <Selector
        label="Trạng thái"
        size="sm"
        width="100%"
        value={filters.status ?? FILTER_ALL}
        options={STATUS_FILTER_OPTIONS}
        onChange={(value) => {
          onChangeFilters({ ...filters, status: value === FILTER_ALL ? undefined : value });
        }}
      />

      <Selector
        label="Dự án"
        size="sm"
        width="100%"
        value={filters.project ?? FILTER_ALL}
        options={projectOptions}
        onChange={(value) => {
          onChangeFilters({ ...filters, project: value === FILTER_ALL ? undefined : value });
        }}
      />

      <Selector
        label="Người phụ trách"
        size="sm"
        width="100%"
        value={filters.assigneeId ?? FILTER_ALL}
        options={assigneeOptions}
        onChange={(value) => {
          onChangeFilters({ ...filters, assigneeId: value === FILTER_ALL ? undefined : value });
        }}
      />

      <Selector
        label="Nhãn phân loại"
        size="sm"
        width="100%"
        value={filters.tagId ?? FILTER_ALL}
        options={tagOptions}
        onChange={(value) => {
          onChangeFilters({ ...filters, tagId: value === FILTER_ALL ? undefined : value });
        }}
      />

      <Selector
        label="Trạng thái chặn"
        size="sm"
        width="100%"
        value={filters.blocked ? 'blocked' : FILTER_ALL}
        options={blockedOptions}
        onChange={(value) => {
          onChangeFilters({ ...filters, blocked: value === 'blocked' ? true : undefined });
        }}
      />

      <div {...stylex.props(qtaskStyles.filterActions)}>
        <Button variant="ghost" size="sm" label="Đặt lại" onClick={onReset} />
        <Button variant="secondary" size="sm" label="Áp dụng" onClick={onClose} />
      </div>
    </div>
  );
}
