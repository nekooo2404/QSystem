export type FileKind = 'PDF' | 'XLSX' | 'DOCX' | 'JSON' | 'OTHER';
export type ScopeTab = 'all' | 'recent' | 'shared' | 'starred';

export interface ApiFileItem {
  id: string;
  key: string;
  displayName?: string;
  mimeType?: string;
  size?: number;
  uploaderName?: string;
  createdAt?: string;
}

export interface FileRow {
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

export interface FolderItem {
  id: string;
  name: string;
  count: number;
}

export interface PresignResult {
  fileId: string;
  uploadUrl: string;
}

export interface DownloadResult {
  id: string;
  url: string;
}

export const FILES_BUCKET = 'qsystem-docs';
export const STORAGE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024;
export const STORAGE_FILES_KEY = 'qsystem:files:list:v1';
export const STORAGE_FOLDERS_KEY = 'qsystem:files:folders:v1';
export const STORAGE_QUOTA_KEY = 'qsystem:files:quota:v1';

export const FILE_TABS: readonly { id: ScopeTab; label: string }[] = [
  { id: 'all', label: 'Tất cả tài liệu' },
  { id: 'recent', label: 'Gần đây' },
  { id: 'shared', label: 'Đã chia sẻ' },
  { id: 'starred', label: 'Đã đánh dấu' },
];

export const FILE_TYPE_FILTERS: readonly { id: 'ALL' | FileKind; label: string }[] = [
  { id: 'ALL', label: 'Tất cả định dạng' },
  { id: 'PDF', label: 'Tài liệu PDF' },
  { id: 'XLSX', label: 'Bảng tính XLSX' },
  { id: 'DOCX', label: 'Văn bản DOCX' },
  { id: 'JSON', label: 'Dữ liệu JSON' },
];

export const INITIAL_FOLDERS: FolderItem[] = [
  { id: 'chung', name: 'Tài liệu chung', count: 0 },
  { id: 'du-an', name: 'QSystem / Dự án', count: 0 },
  { id: 'nhan-su', name: 'Nhân sự / HRM', count: 0 },
];
