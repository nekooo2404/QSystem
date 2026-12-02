'use client';

import * as React from 'react';
import { Users, X } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { toast } from '../../../components/ui';
import { createChatConversation } from '../../../lib/adapters/social-chat.adapter';
import {
  searchSocialMentions,
  type SocialMentionCandidate,
} from '../../../lib/adapters/social.adapter';
import { useMessenger } from './messenger-context.store';
import { errMsg } from './messenger.utils';

export function FloatingComposeWindow() {
  const ctx = useMessenger()!;
  const me = ctx.me!;

  const [mode, setMode] = React.useState<'DIRECT' | 'GROUP'>('DIRECT');
  const [groupTitle, setGroupTitle] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<SocialMentionCandidate[]>([]);
  const [selected, setSelected] = React.useState<SocialMentionCandidate[]>([]);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchSocialMentions(query.trim()).then((items) => {
        if (!cancelled) {
          setResults(items.filter((u) => u.id !== me.id));
        }
      });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, me.id]);

  async function handleStart(event: React.FormEvent) {
    event.preventDefault();
    if (selected.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await ctx.createNewConversation({
        type: mode,
        title: mode === 'GROUP' ? groupTitle.trim() || undefined : undefined,
        memberIds: selected.map((u) => u.id),
      });
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="qsocial-messenger-win" aria-label="Tin nhắn mới">
      <header className="qsocial-messenger-win-head">
        <Text as="span" size="sm" weight="semibold">
          Tin nhắn mới
        </Text>
        <button
          type="button"
          className="qsocial-messenger-icon-btn"
          aria-label="Đóng tin nhắn mới"
          onClick={ctx.closeCompose}
        >
          <X size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>

      <form
        onSubmit={handleStart}
        style={{
          display: 'grid',
          gridTemplateRows: 'auto minmax(0, 1fr) auto',
          minHeight: 0,
          flex: 1,
        }}
      >
        <div
          style={{
            padding: 'var(--spacing-3)',
            borderBottom: '1px solid var(--color-border)',
            display: 'grid',
            gap: 'var(--spacing-2)',
          }}
        >
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              type="button"
              size="sm"
              variant={mode === 'DIRECT' ? 'primary' : 'ghost'}
              label="Nhắn 1-1"
              onClick={() => {
                setMode('DIRECT');
                setSelected((cur) => cur.slice(0, 1));
              }}
            />
            <Button
              type="button"
              size="sm"
              variant={mode === 'GROUP' ? 'primary' : 'ghost'}
              label="Nhóm chat"
              icon={<Users size={13} strokeWidth={1.6} aria-hidden="true" />}
              onClick={() => setMode('GROUP')}
            />
          </div>

          {mode === 'GROUP' ? (
            <TextInput
              type="text"
              size="sm"
              width="100%"
              label="Tên nhóm trò chuyện"
              isLabelHidden
              placeholder="Tên nhóm chat..."
              value={groupTitle}
              onChange={setGroupTitle}
            />
          ) : null}

          <TextInput
            type="text"
            size="sm"
            width="100%"
            label="Đến đồng nghiệp"
            isLabelHidden
            placeholder="Đến: Tìm tên đồng nghiệp"
            value={query}
            onChange={setQuery}
          />

          {selected.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {selected.map((u) => (
                <Badge key={u.id} variant="info" label={u.name} />
              ))}
            </div>
          ) : null}
        </div>

        <div className="qsocial-chat-scroller" style={{ padding: 8 }}>
          {results.map((u) => {
            const picked = selected.some((s) => s.id === u.id);
            return (
              <button
                key={u.id}
                type="button"
                className={`qsocial-chat-conv-btn${picked ? ' qsocial-chat-conv-btn-active' : ''}`}
                onClick={() => {
                  if (mode === 'DIRECT') {
                    void ctx.createNewConversation({ type: 'DIRECT', memberIds: [u.id] });
                  } else {
                    setSelected((cur) =>
                      picked ? cur.filter((x) => x.id !== u.id) : [...cur, u],
                    );
                  }
                }}
              >
                <Avatar name={u.name} src={u.avatarUrl ?? undefined} size="sm" tooltip={false} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Text as="span" size="sm" weight="medium">
                    {u.name}
                  </Text>
                  {u.departmentName ? (
                    <Text as="span" size="sm" color="secondary" style={{ display: 'block' }}>
                      {u.departmentName}
                    </Text>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>

        {mode === 'GROUP' ? (
          <div style={{ padding: 'var(--spacing-3)', borderTop: '1px solid var(--color-border)' }}>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              width="100%"
              label={submitting ? 'Đang tạo...' : 'Tạo nhóm chat'}
              isDisabled={selected.length === 0 || submitting}
            />
          </div>
        ) : null}
      </form>
    </section>
  );
}

/** Bottom-right Facebook Messenger dock: up to 3 floating chat windows + Chat Heads stack + Compose FAB. */
