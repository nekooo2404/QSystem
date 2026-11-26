'use client';

import * as React from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack } from '@astryxdesign/core/HStack';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  createTag,
  deleteTag,
  getTagBadgeVariant,
  TAG_COLOR_OPTIONS,
  updateTag,
  type CompanyTag,
  type TagColor,
} from '../../lib/adapters/tasks.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { toast } from '../ui';
import { qtaskStyles } from './qtask.styles';

export interface TagManagementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tags: CompanyTag[];
  onTagsChanged: (nextTags: CompanyTag[]) => void;
}

export function TagManagementDialog({
  open,
  onOpenChange,
  tags,
  onTagsChanged,
}: TagManagementDialogProps) {
  const [name, setName] = React.useState('');
  const [color, setColor] = React.useState<TagColor>('blue');
  const [nameError, setNameError] = React.useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editColor, setEditColor] = React.useState<TagColor>('blue');
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const nameInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open) return;
    setName('');
    setColor('blue');
    setNameError(undefined);
    setSubmitError(null);
    setEditingId(null);
  }, [open]);

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Vui lòng nhập tên nhãn.');
      nameInputRef.current?.focus();
      return;
    }
    setNameError(undefined);
    setSubmitError(null);
    setSaving(true);
    try {
      const res = await createTag({ name: trimmed, color });
      const next = [...tags, { ...res.tag, taskCount: 0 }].sort((a, b) =>
        a.name.localeCompare(b.name, 'vi'),
      );
      onTagsChanged(next);
      setName('');
      setColor('blue');
      toast.success(`Đã tạo nhãn "${res.tag.name}"`);
    } catch (err) {
      setSubmitError(
        err instanceof ApiError ? humanizeApiError(err.code, err.status) : humanizeApiError(),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(tagId: string) {
    if (busyId === tagId) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setSubmitError('Tên nhãn không được để trống.');
      return;
    }
    setSubmitError(null);
    setBusyId(tagId);
    try {
      const res = await updateTag(tagId, { name: trimmed, color: editColor });
      onTagsChanged(
        tags
          .map((t) => (t.id === tagId ? { ...t, name: res.tag.name, color: res.tag.color } : t))
          .sort((a, b) => a.name.localeCompare(b.name, 'vi')),
      );
      setEditingId(null);
      toast.success(`Đã cập nhật nhãn "${res.tag.name}"`);
    } catch (err) {
      setSubmitError(
        err instanceof ApiError ? humanizeApiError(err.code, err.status) : humanizeApiError(),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(tag: CompanyTag) {
    if (busyId === tag.id) return;
    setSubmitError(null);
    setBusyId(tag.id);
    try {
      await deleteTag(tag.id);
      onTagsChanged(tags.filter((t) => t.id !== tag.id));
      if (editingId === tag.id) setEditingId(null);
      toast.success(`Đã xóa nhãn "${tag.name}"`);
    } catch (err) {
      setSubmitError(
        err instanceof ApiError ? humanizeApiError(err.code, err.status) : humanizeApiError(),
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={540} padding={0} purpose="form">
      <Layout
        height="auto"
        header={
          <DialogHeader
            title="Quản lý nhãn công ty"
            subtitle="Tạo, chỉnh sửa và chuẩn hóa nhãn phân loại dùng chung cho toàn doanh nghiệp"
            onOpenChange={onOpenChange}
            hasDivider
          />
        }
        content={
          <LayoutContent padding={5}>
            <VStack gap={4}>
              {submitError ? (
                <div role="alert">
                  <Banner status="error" title="Không thể cập nhật nhãn" description={submitError} />
                </div>
              ) : null}

              <form
                aria-label="Tạo nhãn mới"
                noValidate
                onSubmit={(event) => void handleCreate(event)}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    (event.nativeEvent.isComposing || event.keyCode === 229)
                  ) {
                    event.preventDefault();
                  }
                }}
                {...stylex.props(qtaskStyles.tagFormRow)}
              >
                <div {...stylex.props(qtaskStyles.flexGrowMinZero)}>
                  <TextInput
                    ref={nameInputRef}
                    label="Tên nhãn mới"
                    isRequired
                    size="sm"
                    width="100%"
                    value={name}
                    placeholder="Ví dụ: Khẩn cấp, Pháp lý, Khách hàng VIP"
                    onChange={(val) => {
                      setName(val);
                      if (nameError) setNameError(undefined);
                    }}
                    status={nameError ? { type: 'error', message: nameError } : undefined}
                  />
                </div>
                <div {...stylex.props(qtaskStyles.tagColorPickerWrap)}>
                  <Selector
                    label="Màu nhãn"
                    size="sm"
                    width="100%"
                    value={color}
                    options={TAG_COLOR_OPTIONS.map((opt) => ({
                      value: opt.value,
                      label: opt.label,
                    }))}
                    onChange={(val) => setColor(val as TagColor)}
                  />
                </div>
                <div {...stylex.props(qtaskStyles.tagSubmitWrap)}>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    label="Thêm nhãn"
                    icon={<Plus size={14} strokeWidth={1.5} aria-hidden="true" />}
                    isDisabled={saving}
                    isLoading={saving}
                  />
                </div>
              </form>

              {tags.length === 0 ? (
                <Text type="supporting" color="secondary">
                  Chưa có nhãn phân loại nào. Tạo nhãn đầu tiên ở biểu mẫu phía trên.
                </Text>
              ) : (
                <ul aria-label="Danh sách nhãn công ty" {...stylex.props(qtaskStyles.plainList)}>
                  {tags.map((tag) => {
                    const isEditing = editingId === tag.id;
                    const rowBusy = busyId === tag.id;
                    return (
                      <li key={tag.id} {...stylex.props(qtaskStyles.detailListRow)}>
                        {isEditing ? (
                          <HStack gap={2} vAlign="center" xstyle={qtaskStyles.flexGrowMinZero} wrap="wrap">
                            <div {...stylex.props(qtaskStyles.flexGrowMinZero)}>
                              <TextInput
                                label={`Sửa tên nhãn ${tag.name}`}
                                isLabelHidden
                                size="sm"
                                width="100%"
                                value={editName}
                                onChange={setEditName}
                                onKeyDown={(event) => {
                                  if (
                                    event.key === 'Enter' &&
                                    (event.nativeEvent.isComposing || event.keyCode === 229)
                                  ) {
                                    event.preventDefault();
                                  }
                                }}
                              />
                            </div>
                            <div {...stylex.props(qtaskStyles.tagColorPickerWrap)}>
                              <Selector
                                label={`Sửa màu nhãn ${tag.name}`}
                                isLabelHidden
                                size="sm"
                                width="100%"
                                value={editColor}
                                options={TAG_COLOR_OPTIONS.map((opt) => ({
                                  value: opt.value,
                                  label: opt.label,
                                }))}
                                onChange={(val) => setEditColor(val as TagColor)}
                              />
                            </div>
                            <IconButton
                              type="button"
                              variant="primary"
                              size="sm"
                              label={`Lưu nhãn ${tag.name}`}
                              icon={<Check size={14} strokeWidth={1.5} aria-hidden="true" />}
                              isDisabled={rowBusy}
                              onClick={() => void handleSaveEdit(tag.id)}
                            />
                            <IconButton
                              type="button"
                              variant="ghost"
                              size="sm"
                              label="Hủy sửa nhãn"
                              icon={<X size={14} strokeWidth={1.5} aria-hidden="true" />}
                              onClick={() => setEditingId(null)}
                            />
                          </HStack>
                        ) : (
                          <>
                            <HStack gap={2} vAlign="center" xstyle={qtaskStyles.flexGrowMinZero}>
                              <Badge variant={getTagBadgeVariant(tag.color)} label={tag.name} />
                              {typeof tag.taskCount === 'number' ? (
                                <Text type="supporting" color="secondary" hasTabularNumbers>
                                  {`${tag.taskCount} công việc`}
                                </Text>
                              ) : null}
                            </HStack>
                            <HStack gap={1} vAlign="center">
                              <IconButton
                                type="button"
                                variant="ghost"
                                size="sm"
                                label={`Sửa nhãn ${tag.name}`}
                                icon={<Pencil size={14} strokeWidth={1.5} aria-hidden="true" />}
                                isDisabled={rowBusy}
                                onClick={() => {
                                  setEditingId(tag.id);
                                  setEditName(tag.name);
                                  setEditColor(tag.color);
                                }}
                              />
                              <IconButton
                                type="button"
                                variant="ghost"
                                size="sm"
                                label={`Xóa nhãn ${tag.name}`}
                                icon={<Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />}
                                isDisabled={rowBusy}
                                onClick={() => void handleDelete(tag)}
                              />
                            </HStack>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter padding={4} hasDivider>
            <div {...stylex.props(qtaskStyles.modalFooterBar)}>
              <Button variant="secondary" label="Đóng" onClick={() => onOpenChange(false)} />
            </div>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
