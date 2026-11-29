import { toast } from '../../../components/ui';
import { diffCalendarDays, formatRelativeViDate } from '../../../lib/date';
import type { ApiFileItem, FileKind, FileRow } from '../types/files.types';

const isTestEnv = process.env.NODE_ENV === 'test';

export function objectKey(file: File): string {
  return `uploads/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
}

export function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return 'TỆP';
  return name.slice(dot + 1).toUpperCase();
}

export function kindOf(ext: string): FileKind {
  if (ext === 'PDF') return 'PDF';
  if (ext === 'XLSX' || ext === 'XLS' || ext === 'CSV') return 'XLSX';
  if (ext === 'DOCX' || ext === 'DOC') return 'DOCX';
  if (ext === 'JSON') return 'JSON';
  return 'OTHER';
}

export function formatBytes(bytes?: number): string {
  if (typeof bytes !== 'number' || Number.isNaN(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatQuotaBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatDateLabel(iso?: string): string {
  if (!iso) return '—';
  const diff = diffCalendarDays(iso);
  if (Number.isNaN(diff)) return '—';
  return formatRelativeViDate(iso);
}

export function toRemoteRow(item: ApiFileItem): FileRow {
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

export function triggerLocalBlobDownload(row: FileRow) {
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

export function readLocalStorage<T>(key: string, fallback: T): T {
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

export function writeLocalStorage(key: string, value: unknown) {
  if (isTestEnv || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
}
