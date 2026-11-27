'use client';

import * as React from 'react';
import { Paperclip } from 'lucide-react';
import type { SocialPostMediaItem } from '../../lib/adapters/social.adapter';

export interface MediaGalleryProps {
  items: SocialPostMediaItem[];
  isLeadPost?: boolean;
  onOpenLightbox: (items: SocialPostMediaItem[], index: number) => void;
}

export function MediaGallery({ items, isLeadPost = false, onOpenLightbox }: MediaGalleryProps) {
  if (!items || items.length === 0) return null;

  const visualItems = items.filter((m) => m.kind === 'IMAGE' || m.kind === 'VIDEO');
  const fileItems = items.filter((m) => m.kind === 'FILE');
  const displayedVisuals = visualItems.slice(0, 4);
  const overflowCount = Math.max(0, visualItems.length - 4);

  const gridClass =
    displayedVisuals.length === 1
      ? 'qsocial-media-grid qsocial-media-grid-1'
      : 'qsocial-media-grid qsocial-media-grid-multi';

  return (
    <div className="qsocial-media-block">
      {displayedVisuals.length > 0 ? (
        <div className={gridClass}>
          {displayedVisuals.map((item, idx) => {
            const isHeroLcp = isLeadPost && idx === 0;
            const showOverflow = idx === 3 && overflowCount > 0;
            return (
              <div key={item.id} className="qsocial-media-tile">
                {item.kind === 'VIDEO' ? (
                  <video
                    src={item.url}
                    poster={item.thumbnailUrl ?? undefined}
                    controls
                    preload="metadata"
                    className="qsocial-media-video"
                  />
                ) : (
                  <button
                    type="button"
                    className="qsocial-media-img-btn"
                    aria-label={`Xem ${item.fileName}`}
                    onClick={() => onOpenLightbox(visualItems, idx)}
                  >
                    <img
                      src={item.url}
                      alt={item.fileName}
                      className="qsocial-media-img"
                      width={item.width ?? 640}
                      height={item.height ?? 360}
                      decoding="async"
                      fetchPriority={isHeroLcp ? 'high' : undefined}
                      loading={isLeadPost ? undefined : 'lazy'}
                    />
                    {showOverflow ? (
                      <span className="qsocial-media-overflow">+{overflowCount}</span>
                    ) : null}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {fileItems.length > 0 ? (
        <div className="qsocial-file-list">
          {fileItems.map((file) => (
            <a
              key={file.id}
              href={file.url}
              target="_blank"
              rel="noopener noreferrer"
              className="qsocial-file-link"
            >
              <Paperclip size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>{file.fileName}</span>
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
