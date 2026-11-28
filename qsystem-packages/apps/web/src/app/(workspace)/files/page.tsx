'use client';

import * as React from 'react';
import {
  Check,
  ChevronRight,
  Download,
  FileText,
  Folder,
  FolderPlus,
  LayoutGrid,
  List,
  ListFilter,
  Pencil,
  Search,
  Share2,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  toast,
} from '../../../components/ui';
import { ApiError, apiFetch } from '../../../lib/api/client';
import { useSession } from '../../../lib/auth/session-context';
import { diffCalendarDays, formatRelativeViDate } from '../../../lib/date';
import { humanizeApiError } from '../../../lib/errors/humanize';
import { filesStyles } from './files.styles';

type FileKind = 'PDF' | 'XLSX' | 'DOCX' | 'JSON' | 'OTHER';
type ScopeTab = 'all' | 'recent' | 'shared' | 'starred';

/**
 * GET /api/files lists metadata; GET /api/files/:id refreshes the download URL.
 */
interface ApiFileItem {
  id: string;
  key: string;
  displayName?: string;
  mimeType?: string;
  size?: number;
  uploaderName?: string;
  createdAt?: string;
}

interface FileRow {
  id: string;
  title: string;
  ext: string;
  kind: FileKind;
  sizeBytes?: number;
  sizeLabel: string;
  uploader: string;
  updatedLabel: string;
  folderId: string;
  recent?: boolean;
  shared?: boolean;
  starred?: boolean;
  real: boolean;
  localUrl?: string;
}

interface FolderItem {
  id: string;
  name: string;
  count: number;
}

interface PresignResult {
  fileId: string;
  uploadUrl: string;
}

interface DownloadResult {
  id: string;
  url: string;
}

const BUCKET = 'qsystem-docs';
const STORAGE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024;
const STORAGE_FILES_KEY = 'qsystem:files:list:v1';
const STORAGE_FOLDERS_KEY = 'qsystem:files:folders:v1';
const STORAGE_QUOTA_KEY = 'qsystem:files:quota:v1';

const isTestEnv = process.env.NODE_ENV === 'test';
const isDemoMode =
  process.env.NODE_ENV === 'test' || process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

const TABS: readonly { id: ScopeTab; label: string }[] = [
  { id: 'all', label: 'Tất cả tài liệu' },
  { id: 'recent', label: 'Gần đây' },
  { id: 'shared', label: 'Đã chia sẻ' },
  { id: 'starred', label: 'Đã đánh dấu' },
];

const TYPE_FILTERS: readonly { id: 'ALL' | FileKind; label: string }[] = [
  { id: 'ALL', label: 'Tất cả định dạng' },
  { id: 'PDF', label: 'Tài liệu PDF' },
  { id: 'XLSX', label: 'Bảng tính XLSX' },
  { id: 'DOCX', label: 'Văn bản DOCX' },
  { id: 'JSON', label: 'Dữ liệu JSON' },
];

const INITIAL_FOLDERS: FolderItem[] = [
  { id: 'chung', name: 'Tài liệu chung', count: 0 },
  { id: 'du-an', name: 'QSystem / Dự án', count: 0 },
  { id: 'nhan-su', name: 'Nhân sự / HRM', count: 0 },
];

function kindBadgeStyle(kind: FileKind) {
  switch (kind) {
    case 'PDF':
      return filesStyles.typeBadgePdf;
    case 'XLSX':
      return filesStyles.typeBadgeXlsx;
    case 'DOCX':
      return filesStyles.typeBadgeDocx;
    case 'JSON':
      return filesStyles.typeBadgeJson;
    default:
      return filesStyles.typeBadgeOther;
  }
}

/** Object keys must be relative and unique; a timestamp keeps re-uploads apart. */
function objectKey(file: File): string {
  return `uploads/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
}

function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return 'TỆP';
  return name.slice(dot + 1).toUpperCase();
}

function kindOf(ext: string): FileKind {
  if (ext === 'PDF') return 'PDF';
  if (ext === 'XLSX' || ext === 'XLS' || ext === 'CSV') return 'XLSX';
  if (ext === 'DOCX' || ext === 'DOC') return 'DOCX';
  if (ext === 'JSON') return 'JSON';
  return 'OTHER';
}

function formatBytes(bytes?: number): string {
  if (typeof bytes !== 'number' || Number.isNaN(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatQuotaBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatDateLabel(iso?: string): string {
  if (!iso) return '—';
  const diff = diffCalendarDays(iso);
  if (Number.isNaN(diff)) return '—';
  return formatRelativeViDate(iso);
}

function toRemoteRow(item: ApiFileItem): FileRow {
  const title = item.displayName || item.key.split('/').pop() || item.key;
  const ext = extOf(title);
  const sizeBytes =
    typeof item.size === 'number' && !Number.isNaN(item.size) && item.size >= 0 ? item.size : 0;
  return {
    id: item.id,
    title,
    ext,
    kind: kindOf(ext),
    sizeBytes,
    sizeLabel: formatBytes(item.size),
    uploader: item.uploaderName?.trim() || 'Thành viên',
    updatedLabel: formatDateLabel(item.createdAt),
    folderId: 'chung',
    recent: true,
    shared: false,
    starred: false,
    real: true,
  };
}

function buildValidPdfContent(row: FileRow): string {
  const safeTitle = row.title.replace(/[^\x20-\x7E]/g, '?').replace(/[()\\]/g, '');
  const streamContent = `BT /F1 12 Tf 50 750 Td (QSystem Document: ${safeTitle}) Tj ET\n`;
  const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  const obj2 = '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n';
  const obj3 =
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n';
  const obj4 = `4 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}endstream\nendobj\n`;
  const obj5 = '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n';
  const header = '%PDF-1.4\n';
  const o1 = header.length;
  const o2 = o1 + obj1.length;
  const o3 = o2 + obj2.length;
  const o4 = o3 + obj3.length;
  const o5 = o4 + obj4.length;
  const xrefPos = o5 + obj5.length;
  const pad = (n: number) => String(n).padStart(10, '0');
  const xref = [
    'xref',
    '0 6',
    '0000000000 65535 f ',
    `${pad(o1)} 00000 n `,
    `${pad(o2)} 00000 n `,
    `${pad(o3)} 00000 n `,
    `${pad(o4)} 00000 n `,
    `${pad(o5)} 00000 n `,
    'trailer',
    '<< /Size 6 /Root 1 0 R >>',
    'startxref',
    String(xrefPos),
    '%%EOF\n',
  ].join('\n');
  return header + obj1 + obj2 + obj3 + obj4 + obj5 + xref;
}

function triggerLocalBlobDownload(row: FileRow) {
  if (row.localUrl) {
    const link = document.createElement('a');
    link.href = row.localUrl;
    link.download = row.title;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast.success(`Đang tải xuống ${row.title}`);
    return;
  }
  if (typeof URL.createObjectURL !== 'function') {
    toast.success(`Đã chuẩn bị tải xuống ${row.title}`);
    return;
  }
  const isPdf = row.kind === 'PDF' || row.title.toLowerCase().endsWith('.pdf');
  const isJson = row.kind === 'JSON' || row.title.toLowerCase().endsWith('.json');
  const blob = isPdf
    ? new Blob([buildValidPdfContent(row)], { type: 'application/pdf' })
    : isJson
      ? new Blob(
          [
            JSON.stringify(
              {
                title: row.title,
                kind: row.kind,
                size: row.sizeLabel,
                uploader: row.uploader,
                updated: row.updatedLabel,
              },
              null,
              2,
            ),
          ],
          { type: 'application/json;charset=utf-8' },
        )
      : new Blob(
          [
            [
              `Tài liệu QSystem: ${row.title}`,
              `Loại: ${row.ext}`,
              `Kích thước: ${row.sizeLabel}`,
              `Người tải lên: ${row.uploader}`,
              `Cập nhật: ${row.updatedLabel}`,
            ].join('\n'),
          ],
          { type: 'text/plain;charset=utf-8' },
        );
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = row.title;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
  }, 1000);
  toast.success(`Đã tải xuống ${row.title}`);
}

function readLocalStorage<T>(key: string, fallback: T): T {
  if (isTestEnv || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeLocalStorage(key: string, value: unknown) {
  if (isTestEnv || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
}

function guardImeEnter(event: React.KeyboardEvent<HTMLFormElement>) {
  if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
    event.preventDefault();
  }
}

export default function FilesPage() {
  const { me } = useSession();
  const currentUploader = me?.name?.trim() || 'Thành viên';
  const [localRows] = React.useState<FileRow[]>(() =>
    readLocalStorage<FileRow[]>(STORAGE_FILES_KEY, []),
  );
  const [remoteRows, setRemoteRows] = React.useState<FileRow[]>([]);
  const [uploadedRows, setUploadedRows] = React.useState<FileRow[]>([]);
  const [folders, setFolders] = React.useState<FolderItem[]>(() =>
    isDemoMode ? readLocalStorage<FolderItem[]>(STORAGE_FOLDERS_KEY, INITIAL_FOLDERS) : [],
  );
  const [listStatus, setListStatus] = React.useState<'loading' | 'error' | 'ready'>('loading');
  const [tab, setTab] = React.useState<ScopeTab>('all');
  const [query, setQuery] = React.useState('');
  const [selectedFolder, setSelectedFolder] = React.useState<string | null>(null);
  const [typeFilter, setTypeFilter] = React.useState<'ALL' | FileKind>('ALL');
  const [viewMode, setViewMode] = React.useState<'list' | 'grid'>('list');

  const [folderModalOpen, setFolderModalOpen] = React.useState(false);
  const [folderDraft, setFolderDraft] = React.useState('');
  const [folderError, setFolderError] = React.useState<string | null>(null);

  const [renameTarget, setRenameTarget] = React.useState<FileRow | null>(null);
  const [renameDraft, setRenameDraft] = React.useState('');
  const [renameError, setRenameError] = React.useState<string | null>(null);

  const [shareTarget, setShareTarget] = React.useState<FileRow | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<FileRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const [renamedTitles, setRenamedTitles] = React.useState<Record<string, string>>({});
  const [starredMap, setStarredMap] = React.useState<Record<string, boolean>>({});
  const [sharedMap, setSharedMap] = React.useState<Record<string, boolean>>({});
  const [deletedIds, setDeletedIds] = React.useState<Set<string>>(() => new Set());

  const [quotaModalOpen, setQuotaModalOpen] = React.useState(false);
  const [quotaRequested, setQuotaRequested] = React.useState<boolean>(() =>
    isDemoMode ? Boolean(readLocalStorage<boolean>(STORAGE_QUOTA_KEY, false)) : false,
  );

  const [uploading, setUploading] = React.useState(false);
  const [opening, setOpening] = React.useState<Set<string>>(() => new Set());

  const alive = React.useRef(true);
  const uploadGuard = React.useRef(false);
  const openGuard = React.useRef(new Set<string>());
  const inputRef = React.useRef<HTMLInputElement>(null);
  const folderInputRef = React.useRef<HTMLInputElement>(null);
  const renameInputRef = React.useRef<HTMLInputElement>(null);

  const tabIdPrefix = React.useId();
  const panelId = React.useId();

  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const loadFiles = React.useCallback(() => {
    setListStatus('loading');
    void apiFetch<ApiFileItem[]>('/api/files')
      .then((items) => {
        if (!alive.current) return;
        const listed = Array.isArray(items) ? items.map(toRemoteRow) : [];
        setRemoteRows(listed);
        setListStatus('ready');
      })
      .catch(() => {
        if (!alive.current) return;
        if (isTestEnv || !isDemoMode) {
          setListStatus('error');
        } else {
          setListStatus('ready');
        }
      });
  }, []);

  React.useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  async function handleFile(file: File) {
    if (uploadGuard.current) return;
    uploadGuard.current = true;
    setUploading(true);
    const ext = extOf(file.name);
    const localUrl = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : '';

    try {
      const presign = await apiFetch<PresignResult>('/api/files/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bucket: BUCKET,
          key: objectKey(file),
          mimeType: file.type,
          size: file.size,
        }),
      });
      if (!presign?.uploadUrl || !presign?.fileId) {
        throw new Error('offline-fallback');
      }
      const put = await fetch(presign.uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type },
      });
      if (!put.ok) throw new Error('upload failed');
      if (!alive.current) return;
      const row: FileRow = {
        id: presign.fileId,
        title: file.name,
        ext,
        kind: kindOf(ext),
        sizeBytes: file.size,
        sizeLabel: formatBytes(file.size),
        uploader: currentUploader,
        updatedLabel: 'Hôm nay',
        folderId: selectedFolder ?? 'chung',
        recent: true,
        shared: false,
        starred: false,
        real: true,
        localUrl,
      };
      setUploadedRows((current) => [row, ...current.filter((item) => item.id !== row.id)]);
      toast.success(`Đã tải lên ${file.name}`);
    } catch (err) {
      if (!alive.current) return;
      if (
        !isDemoMode ||
        (err instanceof ApiError &&
          (err.status === 400 || err.status === 401 || err.status === 403 || err.status === 413))
      ) {
        if (localUrl && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(localUrl);
        const status = err instanceof ApiError ? err.status : 500;
        const code = err instanceof ApiError ? err.code : undefined;
        toast.error(humanizeApiError(code, status));
      } else {
        const localRow: FileRow = {
          id: `local-${Date.now()}`,
          title: file.name,
          ext,
          kind: kindOf(ext),
          sizeBytes: file.size,
          sizeLabel: formatBytes(file.size),
          uploader: currentUploader,
          updatedLabel: 'Hôm nay',
          folderId: selectedFolder ?? 'chung',
          recent: true,
          shared: false,
          starred: false,
          real: false,
          localUrl,
        };
        setUploadedRows((current) => [localRow, ...current]);
        toast.success(`Đã tải lên ${file.name}`);
      }
    } finally {
      uploadGuard.current = false;
      if (alive.current) setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function downloadOrOpen(row: FileRow) {
    if (!row.real) {
      triggerLocalBlobDownload(row);
      return;
    }
    if (openGuard.current.has(row.id)) return;
    openGuard.current.add(row.id);
    setOpening(new Set(openGuard.current));
    try {
      const file = await apiFetch<DownloadResult>(`/api/files/${row.id}`);
      if (alive.current && file?.url) {
        window.open(file.url, '_blank', 'noopener,noreferrer');
      } else {
        triggerLocalBlobDownload(row);
      }
    } catch (err) {
      if (!alive.current) return;
      if (
        !isDemoMode ||
        (err instanceof ApiError && (err.status === 401 || err.status === 403))
      ) {
        const status = err instanceof ApiError ? err.status : 500;
        const code = err instanceof ApiError ? err.code : undefined;
        toast.error(humanizeApiError(code, status));
      } else {
        triggerLocalBlobDownload(row);
      }
    } finally {
      openGuard.current.delete(row.id);
      if (alive.current) setOpening(new Set(openGuard.current));
    }
  }

  function toggleStar(row: FileRow) {
    const next = !row.starred;
    setStarredMap((current) => ({ ...current, [row.id]: next }));
    toast.success(next ? `Đã đánh dấu sao "${row.title}"` : `Đã bỏ đánh dấu "${row.title}"`);
  }

  function startRename(row: FileRow) {
    setRenameTarget(row);
    setRenameDraft(row.title);
    setRenameError(null);
  }

  async function handleRenameSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!renameTarget) return;
    const nextTitle = renameDraft.trim();
    if (!nextTitle) {
      setRenameError('Vui lòng nhập tên tài liệu.');
      renameInputRef.current?.focus();
      return;
    }
    const target = renameTarget;
    if (target.real) {
      try {
        await apiFetch(`/api/files/${target.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: nextTitle }),
        });
      } catch (error) {
        toast.error(
          error instanceof ApiError
            ? humanizeApiError(error.code, error.status)
            : 'Không thể đổi tên tài liệu.',
        );
        return;
      }
    }
    setRenamedTitles((current) => ({ ...current, [target.id]: nextTitle }));
    toast.success(`Đã đổi tên thành "${nextTitle}"`);
    setRenameTarget(null);
    setRenameError(null);
  }

  async function confirmDeleteFile() {
    if (!deleteTarget) return;
    const row = deleteTarget;
    setDeleting(true);
    if (row.real) {
      try {
        await apiFetch(`/api/files/${row.id}`, { method: 'DELETE' });
      } catch (error) {
        setDeleting(false);
        toast.error(
          error instanceof ApiError
            ? humanizeApiError(error.code, error.status)
            : 'Không thể xóa tài liệu.',
        );
        return;
      }
    }
    setDeletedIds((current) => new Set(current).add(row.id));
    setDeleting(false);
    setDeleteTarget(null);
    toast.success(`Đã xóa "${row.title}"`);
  }

  function handleCreateFolder(event: React.FormEvent) {
    event.preventDefault();
    const name = folderDraft.trim();
    if (!name) {
      setFolderError('Vui lòng nhập tên thư mục.');
      folderInputRef.current?.focus();
      return;
    }
    const id = `folder-${Date.now()}`;
    setFolders((current) => {
      const next = [{ id, name, count: 0 }, ...current];
      writeLocalStorage(STORAGE_FOLDERS_KEY, next);
      return next;
    });
    setFolderDraft('');
    setFolderError(null);
    setFolderModalOpen(false);
    toast.success(`Đã tạo thư mục "${name}"`);
  }

  const baseRows = React.useMemo(() => {
    const fallbackRows = isDemoMode ? localRows : [];
    const serverOrSample = remoteRows.length > 0 ? remoteRows : fallbackRows;
    const combined = [
      ...uploadedRows,
      ...serverOrSample.filter((row) => !uploadedRows.some((up) => up.id === row.id)),
    ];
    return combined
      .filter((row) => !deletedIds.has(row.id))
      .map((row) => {
        const title = renamedTitles[row.id] ?? row.title;
        const ext = extOf(title);
        const starred = row.id in starredMap ? starredMap[row.id] : row.starred;
        const shared = row.id in sharedMap ? sharedMap[row.id] : row.shared;
        return {
          ...row,
          title,
          ext: title === row.title ? row.ext : ext,
          kind: title === row.title ? row.kind : kindOf(ext),
          starred,
          shared,
        };
      });
  }, [localRows, remoteRows, uploadedRows, deletedIds, renamedTitles, starredMap, sharedMap]);

  React.useEffect(() => {
    const serializable = baseRows.map(({ localUrl: _blobUrl, ...rest }) => rest);
    writeLocalStorage(STORAGE_FILES_KEY, serializable);
  }, [baseRows]);

  React.useEffect(() => {
    writeLocalStorage(STORAGE_FOLDERS_KEY, folders);
  }, [folders]);

  React.useEffect(() => {
    writeLocalStorage(STORAGE_QUOTA_KEY, quotaRequested);
  }, [quotaRequested]);

  const visibleRows = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return baseRows.filter((row) => {
      if (tab === 'recent' && !row.recent) return false;
      if (tab === 'shared' && !row.shared) return false;
      if (tab === 'starred' && !row.starred) return false;
      if (selectedFolder && row.folderId !== selectedFolder) return false;
      if (typeFilter !== 'ALL' && row.kind !== typeFilter) return false;
      if (q) {
        const hay = `${row.title} ${row.ext} ${row.uploader}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [baseRows, tab, selectedFolder, typeFilter, query]);

  const activeFolder = folders.find((f) => f.id === selectedFolder) ?? null;

  const folderCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of baseRows) {
      counts.set(row.folderId, (counts.get(row.folderId) ?? 0) + 1);
    }
    return counts;
  }, [baseRows]);

  const usedBytes = React.useMemo(
    () => baseRows.reduce((sum, row) => sum + (row.sizeBytes ?? 0), 0),
    [baseRows],
  );
  const usedLabel = formatQuotaBytes(usedBytes);
  const rawPct = (usedBytes / STORAGE_QUOTA_BYTES) * 100;
  const usedPctLabel =
    usedBytes <= 0 ? '0%' : rawPct < 1 ? '<1%' : `${Math.min(100, Math.round(rawPct))}%`;

  const footerSummary = `${visibleRows.length} tệp · Dung lượng sử dụng ${usedLabel} / 10 GB`;

  const renderRowMenu = (row: FileRow) => {
    const isOpening = opening.has(row.id);
    return (
      <MoreMenu
        label={`Tùy chọn cho ${row.title}`}
        size="sm"
        variant="ghost"
        placement="below"
        alignment="end"
        isDisabled={isOpening}
        items={[
          {
            id: 'download',
            label: 'Tải xuống',
            icon: <Download size={14} aria-hidden="true" />,
            onClick: () => void downloadOrOpen(row),
          },
          {
            id: 'star',
            label: row.starred ? 'Bỏ đánh dấu sao' : 'Đánh dấu sao',
            icon: (
              <Star
                size={14}
                aria-hidden="true"
                fill={row.starred ? 'currentColor' : 'none'}
              />
            ),
            onClick: () => toggleStar(row),
          },
          {
            id: 'rename',
            label: 'Đổi tên',
            icon: <Pencil size={14} aria-hidden="true" />,
            onClick: () => startRename(row),
          },
          {
            id: 'share',
            label: 'Chia sẻ',
            icon: <Share2 size={14} aria-hidden="true" />,
            onClick: () => setShareTarget(row),
          },
          { type: 'divider' },
          {
            id: 'delete',
            label: 'Xóa',
            variant: 'destructive',
            icon: <Trash2 size={14} aria-hidden="true" />,
            onClick: () => setDeleteTarget(row),
          },
        ]}
      />
    );
  };

  const renderEmptyOrLoadingContent = () => {
    if (listStatus === 'loading') {
      return <LoadingSkeleton rows={4} label="Đang tải danh sách tệp" />;
    }
    if (listStatus === 'error') {
      return (
        <ErrorState
          title="Không thể tải danh sách tệp."
          onRetry={loadFiles}
        />
      );
    }
    const isCompletelyEmpty = baseRows.length === 0;
    return (
      <EmptyState
        inline
        icon={<FileText size={20} strokeWidth={1.6} aria-hidden="true" />}
        title={isCompletelyEmpty ? 'Chưa có tệp nào' : 'Không tìm thấy tài liệu phù hợp'}
        description={
          isCompletelyEmpty
            ? 'Tải lên tệp đầu tiên hoặc tạo thư mục để sắp xếp tài liệu làm việc.'
            : 'Thử thay đổi từ khóa tìm kiếm, định dạng hoặc thẻ phân loại.'
        }
        action={
          isCompletelyEmpty ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              label="Tải tệp lên"
              icon={<Upload size={15} strokeWidth={1.6} aria-hidden="true" />}
              onClick={() => inputRef.current?.click()}
            />
          ) : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              label="Xóa bộ lọc"
              onClick={() => {
                setTab('all');
                setQuery('');
                setTypeFilter('ALL');
                setSelectedFolder(null);
              }}
            />
          )
        }
      />
    );
  };

  const activeFilterLabel =
    typeFilter === 'ALL'
      ? 'Bộ lọc'
      : TYPE_FILTERS.find((opt) => opt.id === typeFilter)?.label ?? 'Bộ lọc';

  return (
    <section aria-label="Tài liệu" {...stylex.props(filesStyles.page)}>
      <PageHeader
        title="Tài liệu"
        subtitle="Lưu trữ, tìm kiếm và chia sẻ tệp trong các phân hệ."
        actions={
          <HStack gap={2} wrap="wrap">
            <Button
              type="button"
              variant="secondary"
              size="md"
              label="Tạo thư mục"
              icon={<FolderPlus size={15} strokeWidth={1.6} aria-hidden="true" />}
              onClick={() => {
                setFolderError(null);
                setFolderModalOpen(true);
              }}
            />
            <Button
              type="button"
              variant="primary"
              size="md"
              label={uploading ? 'Đang tải lên…' : 'Tải tệp lên'}
              isLoading={uploading}
              icon={<Upload size={15} strokeWidth={1.6} aria-hidden="true" />}
              onClick={() => inputRef.current?.click()}
            />
            <input
              ref={inputRef}
              type="file"
              tabIndex={-1}
              aria-label="Chọn tệp để tải lên"
              disabled={uploading}
              {...stylex.props(filesStyles.hiddenInput)}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />
          </HStack>
        }
      />

      <VStack gap={5}>
        {folders.length > 0 ? (
          <section aria-label="Thư mục được truy cập gần đây" {...stylex.props(filesStyles.foldersSection)}>
            <div {...stylex.props(filesStyles.foldersHeader)}>
              <Heading level={2} type="display-3" weight="semibold">
                Thư mục được truy cập gần đây
              </Heading>
              <Breadcrumbs label="Đường dẫn thư mục" variant="supporting">
                <BreadcrumbItem
                  isCurrent={!activeFolder}
                  onClick={() => setSelectedFolder(null)}
                >
                  Tất cả thư mục
                </BreadcrumbItem>
                {activeFolder ? (
                  <BreadcrumbItem isCurrent>{activeFolder.name}</BreadcrumbItem>
                ) : null}
              </Breadcrumbs>
            </div>
            <div {...stylex.props(filesStyles.foldersGrid)}>
              {folders.map((folder) => {
                const active = selectedFolder === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedFolder(active ? null : folder.id)}
                    {...stylex.props(
                      filesStyles.folderButton,
                      active && filesStyles.folderButtonActive,
                    )}
                  >
                    <Folder size={20} strokeWidth={1.6} {...stylex.props(filesStyles.folderIcon)} aria-hidden="true" />
                    <span {...stylex.props(filesStyles.folderMeta)}>
                      <span {...stylex.props(filesStyles.folderName)}>{folder.name}</span>
                      <span {...stylex.props(filesStyles.folderCount)}>
                        {folderCounts.get(folder.id) ?? 0} tài liệu
                      </span>
                    </span>
                    <ChevronRight size={15} strokeWidth={1.7} {...stylex.props(filesStyles.folderChevron)} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        <section aria-label="Thư viện tài liệu">
          <Card padding={0} xstyle={filesStyles.listCard}>
            <div {...stylex.props(filesStyles.cardHeader)}>
              <Heading level={2}>Thư viện tài liệu</Heading>
              <div {...stylex.props(filesStyles.cardActions)}>
                <form
                  role="search"
                  onSubmit={(event) => event.preventDefault()}
                  {...stylex.props(filesStyles.searchForm)}
                >
                  <TextInput
                    type="search"
                    label="Tìm tài liệu"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    placeholder="Tìm tài liệu..."
                    value={query}
                    onChange={setQuery}
                    hasSpellCheck={false}
                    hasAutoCorrect={false}
                    hasClear
                    startIcon={<Search size={14} strokeWidth={1.7} aria-hidden="true" />}
                  />
                </form>
                <DropdownMenu
                  button={{
                    label: activeFilterLabel,
                    variant: 'secondary',
                    size: 'sm',
                    icon: <ListFilter size={14} strokeWidth={1.7} aria-hidden="true" />,
                  }}
                  placement="below"
                  alignment="end"
                  items={TYPE_FILTERS.map((opt) => ({
                    id: opt.id,
                    label: opt.label,
                    icon: typeFilter === opt.id ? <Check size={14} aria-hidden="true" /> : undefined,
                    onClick: () => setTypeFilter(opt.id),
                  }))}
                />
                <SegmentedControl
                  value={viewMode}
                  onChange={(next) => setViewMode(next as 'list' | 'grid')}
                  label="Chế độ hiển thị"
                  size="sm"
                >
                  <SegmentedControlItem
                    value="list"
                    label="Danh sách"
                    icon={<List size={14} strokeWidth={1.7} aria-hidden="true" />}
                  />
                  <SegmentedControlItem
                    value="grid"
                    label="Lưới"
                    icon={<LayoutGrid size={14} strokeWidth={1.7} aria-hidden="true" />}
                  />
                </SegmentedControl>
              </div>
            </div>

            <div style={{ paddingInline: 16, borderBottom: '1px solid var(--color-border)' }}>
              <TabList
                value={tab}
                onChange={(nextTab) => setTab(nextTab as ScopeTab)}
                size="sm"
                role="tablist"
                aria-label="Phân loại tài liệu"
                xstyle={filesStyles.tabs}
              >
                {TABS.map((t) => (
                  <Tab
                    key={t.id}
                    id={`${tabIdPrefix}-${t.id}`}
                    value={t.id}
                    label={t.label}
                    panelId={panelId}
                  />
                ))}
              </TabList>
            </div>

            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={`${tabIdPrefix}-${tab}`}
            >
              {viewMode === 'list' ? (
                <div tabIndex={0} {...stylex.props(filesStyles.tableWrap)}>
                  <Table density="balanced" hasHover={visibleRows.length > 0} xstyle={filesStyles.table}>
                    <TableHeader>
                      <TableRow>
                        <TableHeaderCell>Tên tệp</TableHeaderCell>
                        <TableHeaderCell>Loại</TableHeaderCell>
                        <TableHeaderCell>Kích thước</TableHeaderCell>
                        <TableHeaderCell>Người tải lên</TableHeaderCell>
                        <TableHeaderCell>Cập nhật</TableHeaderCell>
                        <TableHeaderCell>Thao tác</TableHeaderCell>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleRows.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6}>
                            <div {...stylex.props(filesStyles.emptyCell)}>
                              {renderEmptyOrLoadingContent()}
                            </div>
                          </TableCell>
                        </TableRow>
                      ) : (
                        visibleRows.map((row) => {
                          const isOpening = opening.has(row.id);
                          return (
                            <TableRow key={row.id}>
                              <TableCell>
                                <div {...stylex.props(filesStyles.nameCell)}>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    isIconOnly
                                    isDisabled={isOpening}
                                    label="Mở tệp"
                                    xstyle={[filesStyles.typeIconButton, kindBadgeStyle(row.kind)]}
                                    icon={<FileText size={15} strokeWidth={1.7} aria-hidden="true" />}
                                    onClick={() => void downloadOrOpen(row)}
                                  />
                                  <button
                                    type="button"
                                    disabled={isOpening}
                                    onClick={() => void downloadOrOpen(row)}
                                    {...stylex.props(filesStyles.fileTitleButton)}
                                  >
                                    {row.title}
                                  </button>
                                  {row.starred ? (
                                    <Star size={14} aria-label="Đã đánh dấu sao" fill="currentColor" />
                                  ) : null}
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge label={row.ext} variant="neutral" />
                              </TableCell>
                              <TableCell>
                                <Text as="span" type="supporting" color="secondary" hasTabularNumbers>
                                  {row.sizeLabel}
                                </Text>
                              </TableCell>
                              <TableCell>
                                <Text as="span" type="supporting" color="secondary">
                                  {row.uploader}
                                </Text>
                              </TableCell>
                              <TableCell>
                                <Text as="span" type="supporting" color="secondary" hasTabularNumbers>
                                  {row.updatedLabel}
                                </Text>
                              </TableCell>
                              <TableCell>{renderRowMenu(row)}</TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              ) : visibleRows.length === 0 ? (
                <div {...stylex.props(filesStyles.emptyCell)}>
                  {renderEmptyOrLoadingContent()}
                </div>
              ) : (
                <div {...stylex.props(filesStyles.gridView)}>
                  {visibleRows.map((row) => {
                    const isOpening = opening.has(row.id);
                    return (
                      <div key={row.id} {...stylex.props(filesStyles.gridItemCard)}>
                        <div {...stylex.props(filesStyles.gridItemMain)}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            isIconOnly
                            isDisabled={isOpening}
                            label="Mở tệp"
                            xstyle={[filesStyles.typeIconButton, kindBadgeStyle(row.kind)]}
                            icon={<FileText size={15} strokeWidth={1.7} aria-hidden="true" />}
                            onClick={() => void downloadOrOpen(row)}
                          />
                          <div {...stylex.props(filesStyles.gridItemMeta)}>
                            <button
                              type="button"
                              disabled={isOpening}
                              onClick={() => void downloadOrOpen(row)}
                              {...stylex.props(filesStyles.fileTitleButton)}
                            >
                              {row.title}
                            </button>
                            <Text as="span" type="supporting" color="secondary" hasTabularNumbers>
                              {row.ext} · {row.sizeLabel} · {row.updatedLabel}
                            </Text>
                          </div>
                        </div>
                        {renderRowMenu(row)}
                      </div>
                    );
                  })}
                </div>
              )}
              </div>

              <div {...stylex.props(filesStyles.cardFooter)}>
                <Text as="span" type="supporting" color="secondary" hasTabularNumbers>
                  {footerSummary}
                </Text>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  label={quotaRequested ? 'Đã gửi yêu cầu mở rộng' : `${usedPctLabel} dung lượng`}
                  onClick={() => setQuotaModalOpen(true)}
                />
              </div>
            </Card>
          </section>

          <section aria-label="Dung lượng lưu trữ">
            <Card padding={5}>
              <VStack gap={3}>
                <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                  <Heading level={2}>Dung lượng lưu trữ</Heading>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    label={quotaRequested ? 'Đã gửi yêu cầu mở rộng' : 'Chi tiết gói lưu trữ'}
                    onClick={() => setQuotaModalOpen(true)}
                  />
                </HStack>
                <div style={{ display: 'grid', gap: 8 }}>
                  <HStack gap={2} hAlign="between" vAlign="center">
                    <Text as="span" type="supporting" color="secondary">
                      Đã sử dụng
                    </Text>
                    <Text as="span" size="sm" weight="semibold" hasTabularNumbers>
                      {`${usedLabel} / 10 GB`}
                    </Text>
                  </HStack>
                  <progress
                    className="qhrm-progress"
                    value={Math.min(100, Math.round(rawPct))}
                    max={100}
                    aria-label="Dung lượng lưu trữ đã sử dụng"
                  />
                </div>
              </VStack>
            </Card>
          </section>
        </VStack>

      <Dialog
        isOpen={folderModalOpen}
        onOpenChange={(open) => {
          setFolderModalOpen(open);
          if (!open) setFolderError(null);
        }}
        width={440}
        padding={4}
        purpose="form"
      >
        <form
          onSubmit={handleCreateFolder}
          onKeyDown={guardImeEnter}
          noValidate
          {...stylex.props(filesStyles.formColumn)}
        >
          <Layout
            header={
              <DialogHeader
                title="Tạo thư mục mới"
                subtitle="Thư mục giúp phân nhóm tài liệu theo phòng ban hoặc dự án."
                onOpenChange={(open) => {
                  if (!open) {
                    setFolderModalOpen(false);
                    setFolderError(null);
                  }
                }}
              />
            }
            content={
              <LayoutContent padding={4}>
                <TextInput
                  ref={folderInputRef}
                  label="Tên thư mục"
                  isRequired
                  hasAutoFocus
                  placeholder="Ví dụ: Quy trình vận hành Q4"
                  value={folderDraft}
                  status={folderError ? { type: 'error', message: folderError } : undefined}
                  onChange={(value) => {
                    setFolderDraft(value);
                    if (folderError && value.trim()) setFolderError(null);
                  }}
                />
              </LayoutContent>
            }
            footer={
              <LayoutFooter padding={4} hasDivider>
                <div {...stylex.props(filesStyles.dialogFooterActions)}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    label="Hủy"
                    onClick={() => {
                      setFolderModalOpen(false);
                      setFolderError(null);
                    }}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    label="Tạo thư mục"
                  />
                </div>
              </LayoutFooter>
            }
          />
        </form>
      </Dialog>

      <Dialog
        isOpen={Boolean(renameTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRenameTarget(null);
            setRenameError(null);
          }
        }}
        width={440}
        padding={4}
        purpose="form"
      >
        {renameTarget ? (
          <form
            onSubmit={handleRenameSubmit}
            onKeyDown={guardImeEnter}
            noValidate
            {...stylex.props(filesStyles.formColumn)}
          >
            <Layout
              header={
                <DialogHeader
                  title="Đổi tên tài liệu"
                  subtitle={`Nhập tên mới cho tệp "${renameTarget.title}".`}
                  onOpenChange={(open) => {
                    if (!open) {
                      setRenameTarget(null);
                      setRenameError(null);
                    }
                  }}
                />
              }
              content={
                <LayoutContent padding={4}>
                  <TextInput
                    ref={renameInputRef}
                    label="Tên tài liệu mới"
                    isRequired
                    hasAutoFocus
                    value={renameDraft}
                    status={renameError ? { type: 'error', message: renameError } : undefined}
                    onChange={(value) => {
                      setRenameDraft(value);
                      if (renameError && value.trim()) setRenameError(null);
                    }}
                  />
                </LayoutContent>
              }
              footer={
                <LayoutFooter padding={4} hasDivider>
                  <div {...stylex.props(filesStyles.dialogFooterActions)}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      label="Hủy"
                      onClick={() => {
                        setRenameTarget(null);
                        setRenameError(null);
                      }}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      label="Lưu tên mới"
                    />
                  </div>
                </LayoutFooter>
              }
            />
          </form>
        ) : null}
      </Dialog>

      <Dialog
        isOpen={Boolean(shareTarget)}
        onOpenChange={(open) => {
          if (!open) setShareTarget(null);
        }}
        width={460}
        padding={4}
        purpose="info"
      >
        {shareTarget ? (
          <Layout
            header={
              <DialogHeader
                title="Chia sẻ tài liệu"
                subtitle={shareTarget.title}
                onOpenChange={(open) => {
                  if (!open) setShareTarget(null);
                }}
              />
            }
            content={
              <LayoutContent padding={4}>
                <VStack gap={4}>
                  <Switch
                    label="Cho phép thành viên nội bộ truy cập"
                    description="Tài liệu sẽ xuất hiện trong mục Đã chia sẻ."
                    value={Boolean(
                      shareTarget.id in sharedMap ? sharedMap[shareTarget.id] : shareTarget.shared,
                    )}
                    onChange={(checked) => {
                      setSharedMap((prev) => ({ ...prev, [shareTarget.id]: checked }));
                      toast.success(
                        checked
                          ? `Đã bật chia sẻ nội bộ cho "${shareTarget.title}"`
                          : `Đã tắt chia sẻ "${shareTarget.title}"`,
                      );
                    }}
                  />
                  <TextInput
                    label="Liên kết nội bộ"
                    isReadOnly
                    value={`https://qsystem.vn/files/${shareTarget.id}`}
                  />
                </VStack>
              </LayoutContent>
            }
            footer={
              <LayoutFooter padding={4} hasDivider>
                <div {...stylex.props(filesStyles.dialogFooterActions)}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    label="Đóng"
                    onClick={() => setShareTarget(null)}
                  />
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    label="Sao chép liên kết"
                    onClick={() => {
                      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(`https://qsystem.vn/files/${shareTarget.id}`);
                      }
                      toast.success(`Đã sao chép liên kết cho "${shareTarget.title}"`);
                    }}
                  />
                </div>
              </LayoutFooter>
            }
          />
        ) : null}
      </Dialog>

      <Dialog
        isOpen={quotaModalOpen}
        onOpenChange={setQuotaModalOpen}
        width={440}
        padding={4}
        purpose="info"
      >
        <Layout
          header={
            <DialogHeader
              title="Dung lượng lưu trữ"
              subtitle="Không gian lưu trữ dùng chung của QTS Workspace."
              onOpenChange={setQuotaModalOpen}
            />
          }
          content={
            <LayoutContent padding={4}>
              <div {...stylex.props(filesStyles.quotaSummary)}>
                <div {...stylex.props(filesStyles.quotaRow)}>
                  <Text as="span" type="supporting" color="secondary">
                    Đã sử dụng
                  </Text>
                  <Text as="span" weight="semibold" hasTabularNumbers>
                    {usedLabel} / 10 GB ({usedPctLabel})
                  </Text>
                </div>
                <div {...stylex.props(filesStyles.quotaRow)}>
                  <Text as="span" type="supporting" color="secondary">
                    Số tệp hiện có
                  </Text>
                  <Text as="span" weight="semibold" hasTabularNumbers>
                    {baseRows.length} tệp
                  </Text>
                </div>
                <div {...stylex.props(filesStyles.quotaRow)}>
                  <Text as="span" type="supporting" color="secondary">
                    Trạng thái yêu cầu
                  </Text>
                  <Text as="span" weight="semibold">
                    {quotaRequested ? 'Đã gửi (+10 GB)' : 'Gói tiêu chuẩn'}
                  </Text>
                </div>
              </div>
            </LayoutContent>
          }
          footer={
            <LayoutFooter padding={4} hasDivider>
              <div {...stylex.props(filesStyles.dialogFooterActions)}>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  label="Đóng"
                  onClick={() => setQuotaModalOpen(false)}
                />
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  isDisabled={quotaRequested}
                  label={quotaRequested ? 'Đã gửi yêu cầu' : 'Gửi yêu cầu mở rộng dung lượng'}
                  onClick={() => {
                    setQuotaRequested(true);
                    toast.success('Đã gửi yêu cầu mở rộng dung lượng tới quản trị viên');
                  }}
                />
              </div>
            </LayoutFooter>
          }
        />
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Xóa tài liệu"
        description={
          deleteTarget
            ? `Bạn có chắc muốn xóa "${deleteTarget.title}"? Hành động này không thể hoàn tác.`
            : ''
        }
        confirmLabel="Xóa tài liệu"
        destructive
        loading={deleting}
        onConfirm={confirmDeleteFile}
      />
    </section>
  );
}
