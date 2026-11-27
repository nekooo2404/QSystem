'use client';

import * as React from 'react';

const TOKEN_RE = /(#[A-Za-z0-9_\u00C0-\u024F\u1E00-\u1EFF-]+|@[A-Za-z0-9_.\u00C0-\u024F\u1E00-\u1EFF-]+)/g;

export interface RichPostContentProps {
  text: string;
  onHashtagClick?: (tag: string) => void;
}

export function RichPostContent({ text, onHashtagClick }: RichPostContentProps) {
  const parts = React.useMemo(() => text.split(TOKEN_RE), [text]);

  return (
    <>
      {parts.map((part, index) => {
        if (!part) return null;
        if (part.startsWith('#') && part.length > 1) {
          const normalized = part.slice(1).toLowerCase();
          return (
            <button
              key={`${index}-${part}`}
              type="button"
              className="qsocial-hashtag-token"
              onClick={() => onHashtagClick?.(normalized)}
            >
              {part}
            </button>
          );
        }
        if (part.startsWith('@') && part.length > 1) {
          return (
            <span key={`${index}-${part}`} className="qsocial-mention-token">
              {part}
            </span>
          );
        }
        return <React.Fragment key={index}>{part}</React.Fragment>;
      })}
    </>
  );
}
