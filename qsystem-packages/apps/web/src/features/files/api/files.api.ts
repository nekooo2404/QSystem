import { apiFetch } from '../../../lib/api/client';
import {
  FILES_BUCKET,
  type ApiFileItem,
  type DownloadResult,
  type PresignResult,
} from '../types/files.types';

export function listFilesApi(): Promise<ApiFileItem[]> {
  return apiFetch<ApiFileItem[]>('/api/files');
}

export function presignFileUploadApi(input: {
  key: string;
  mimeType: string;
  size: number;
}): Promise<PresignResult> {
  return apiFetch<PresignResult>('/api/files/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bucket: FILES_BUCKET,
      key: input.key,
      mimeType: input.mimeType,
      size: input.size,
    }),
  });
}

export function getFileDownloadUrlApi(fileId: string): Promise<DownloadResult> {
  return apiFetch<DownloadResult>(`/api/files/${fileId}`);
}

export function renameFileApi(fileId: string, displayName: string): Promise<unknown> {
  return apiFetch(`/api/files/${fileId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName }),
  });
}

export function deleteFileApi(fileId: string): Promise<unknown> {
  return apiFetch(`/api/files/${fileId}`, { method: 'DELETE' });
}
