import { promises as fs } from 'node:fs';
import path from 'node:path';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { SocialMediaKind, SocialMediaProvider } from '@prisma/client';
import { presignUrl, PRESIGN_EXPIRES_SECONDS } from '../storage/sigv4';

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const FILE_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export interface MediaPresignPlan {
  provider: SocialMediaProvider;
  objectKey: string;
  uploadUrl: string;
  uploadMethod: 'PUT' | 'POST';
  url: string;
  thumbnailUrl: string | null;
  streamUid: string | null;
  expiresInSeconds: number;
}

/**
 * Storage adapter for QSocial media:
 * - Cloudflare R2 (images/files) when R2_* env vars are configured.
 * - Cloudflare Stream (videos) when CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_STREAM_API_TOKEN are configured.
 * - Clean local disk fallback (.local-media/) for development/testing when credentials are not yet provided.
 */
@Injectable()
export class SocialMediaAdapter {
  private readonly localDir = path.resolve(process.cwd(), '.local-media');

  resolveKindAndValidate(
    mimeType: string,
    sizeBytes: number,
    requestedKind?: SocialMediaKind,
  ): SocialMediaKind {
    const normalized = mimeType.toLowerCase().trim();
    if (IMAGE_MIMES.has(normalized)) {
      if (sizeBytes > MAX_IMAGE_BYTES) {
        throw new HttpException(
          { code: 'FILE_TOO_LARGE', message: 'Image exceeds 15MB limit' },
          HttpStatus.BAD_REQUEST,
        );
      }
      return 'IMAGE';
    }
    if (VIDEO_MIMES.has(normalized)) {
      if (sizeBytes > MAX_VIDEO_BYTES) {
        throw new HttpException(
          { code: 'FILE_TOO_LARGE', message: 'Video exceeds 100MB limit' },
          HttpStatus.BAD_REQUEST,
        );
      }
      return 'VIDEO';
    }
    if (FILE_MIMES.has(normalized) && requestedKind !== 'IMAGE' && requestedKind !== 'VIDEO') {
      if (sizeBytes > MAX_FILE_BYTES) {
        throw new HttpException(
          { code: 'FILE_TOO_LARGE', message: 'File exceeds 25MB limit' },
          HttpStatus.BAD_REQUEST,
        );
      }
      return 'FILE';
    }
    throw new HttpException(
      { code: 'INVALID_FILE_TYPE', message: `Unsupported media mimeType: ${mimeType}` },
      HttpStatus.BAD_REQUEST,
    );
  }

  private getR2Config() {
    const accountId = process.env.R2_ACCOUNT_ID?.trim() || process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    const endpoint =
      process.env.R2_ENDPOINT?.trim() ||
      (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
    const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
    const bucket = process.env.R2_BUCKET?.trim();
    const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.trim()?.replace(/\/+$/, '');
    if (!endpoint || !accessKeyId || !secretAccessKey || !bucket || !publicBaseUrl) {
      return null;
    }
    return { endpoint, accessKeyId, secretAccessKey, bucket, publicBaseUrl, region: 'auto' };
  }

  private getStreamConfig() {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    const apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN?.trim();
    const subdomain = process.env.CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN?.trim();
    if (!accountId || !apiToken || !subdomain) {
      return null;
    }
    return { accountId, apiToken, subdomain };
  }

  async createUploadPlan(params: {
    mediaId: string;
    uploaderId: string;
    fileName: string;
    kind: SocialMediaKind;
  }): Promise<MediaPresignPlan> {
    const ext = path.extname(params.fileName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12) || '.bin';
    const objectKey = `social/${params.uploaderId}/${params.mediaId}${ext}`;

    // 1. Cloudflare Stream for videos when configured
    if (params.kind === 'VIDEO') {
      const stream = this.getStreamConfig();
      if (stream) {
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(stream.accountId)}/stream/direct_upload`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${stream.apiToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              maxDurationSeconds: 600,
              meta: { mediaId: params.mediaId, fileName: params.fileName },
            }),
          },
        );
        if (!res.ok) {
          throw new HttpException(
            { code: 'MEDIA_PROVIDER_ERROR', message: 'Failed to create Cloudflare Stream direct upload URL' },
            HttpStatus.BAD_GATEWAY,
          );
        }
        const json = (await res.json()) as { result?: { uid?: string; uploadURL?: string } };
        const uid = json.result?.uid;
        const uploadUrl = json.result?.uploadURL;
        if (!uid || !uploadUrl) {
          throw new HttpException(
            { code: 'MEDIA_PROVIDER_ERROR', message: 'Invalid Cloudflare Stream response' },
            HttpStatus.BAD_GATEWAY,
          );
        }
        return {
          provider: 'CLOUDFLARE_STREAM',
          objectKey: `stream/${uid}`,
          uploadUrl,
          uploadMethod: 'POST',
          url: `https://${stream.subdomain}/${uid}/manifest/video.m3u8`,
          thumbnailUrl: `https://${stream.subdomain}/${uid}/thumbnails/thumbnail.jpg`,
          streamUid: uid,
          expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
        };
      }
    }

    // 2. Cloudflare R2 (SigV4 presigned PUT) when configured
    const r2 = this.getR2Config();
    if (r2) {
      const uploadUrl = presignUrl(
        {
          endpoint: r2.endpoint,
          accessKeyId: r2.accessKeyId,
          secretAccessKey: r2.secretAccessKey,
          region: r2.region,
        },
        'PUT',
        r2.bucket,
        objectKey,
        PRESIGN_EXPIRES_SECONDS,
      );
      return {
        provider: 'R2',
        objectKey,
        uploadUrl,
        uploadMethod: 'PUT',
        url: `${r2.publicBaseUrl}/${objectKey}`,
        thumbnailUrl: null,
        streamUid: null,
        expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
      };
    }

    // 3. Local dev fallback (served through API until Cloudflare keys are configured)
    return {
      provider: 'LOCAL',
      objectKey,
      uploadUrl: `/api/social/media/${encodeURIComponent(params.mediaId)}/upload`,
      uploadMethod: 'PUT',
      url: `/api/social/media/${encodeURIComponent(params.mediaId)}/content`,
      thumbnailUrl: null,
      streamUid: null,
      expiresInSeconds: PRESIGN_EXPIRES_SECONDS,
    };
  }

  localFilePath(mediaId: string): string {
    const safeId = mediaId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) {
      throw new HttpException({ code: 'INVALID_INPUT', message: 'Invalid media id' }, HttpStatus.BAD_REQUEST);
    }
    return path.join(this.localDir, safeId);
  }

  async ensureLocalDir(): Promise<void> {
    await fs.mkdir(this.localDir, { recursive: true });
  }

  async writeLocalBuffer(mediaId: string, data: Buffer): Promise<void> {
    await this.ensureLocalDir();
    await fs.writeFile(this.localFilePath(mediaId), data);
  }

  async deleteMediaObject(media: {
    id: string;
    provider: SocialMediaProvider;
    objectKey: string;
    streamUid: string | null;
  }): Promise<void> {
    if (media.provider === 'LOCAL') {
      await fs.unlink(this.localFilePath(media.id)).catch(() => {
        /* ignore already removed file */
      });
      return;
    }

    if (media.provider === 'CLOUDFLARE_STREAM' && media.streamUid) {
      const stream = this.getStreamConfig();
      if (!stream) return;
      await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(stream.accountId)}/stream/${encodeURIComponent(media.streamUid)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${stream.apiToken}` },
        },
      ).catch(() => {
        /* ignore remote delete errors during cleanup */
      });
      return;
    }

    if (media.provider === 'R2') {
      const r2 = this.getR2Config();
      if (!r2) return;
      const deleteUrl = presignUrl(
        {
          endpoint: r2.endpoint,
          accessKeyId: r2.accessKeyId,
          secretAccessKey: r2.secretAccessKey,
          region: r2.region,
        },
        'DELETE',
        r2.bucket,
        media.objectKey,
        300,
      );
      await fetch(deleteUrl, { method: 'DELETE' }).catch(() => {
        /* ignore remote delete errors during cleanup */
      });
    }
  }
}
