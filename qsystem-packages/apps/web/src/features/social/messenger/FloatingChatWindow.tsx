'use client';

import * as React from 'react';
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ImagePlus,
  Minus,
  MoreHorizontal,
  Palette,
  Send,
  Smile,
  ThumbsUp,
  Trash2,
  Undo2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { IconButton } from '@astryxdesign/core/IconButton';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Socket } from 'socket.io-client';
import { ConfirmDialog, EmptyState, LoadingSkeleton, toast } from '../../../components/ui';
import { MediaLightbox } from '../../../components/qsocial/MediaLightbox';
import {
  addChatMembers,
  clearChatHistory,
  connectSocialChatSocket,
  deleteChatMessage,
  listChatMessages,
  markChatRead,
  sendChatMessage,
  setChatArchived,
  type ChatConversationItem,
  type ChatMemberItem,
  type ChatMessageItem,
} from '../../../lib/adapters/social-chat.adapter';
import {
  searchSocialMentions,
  uploadSocialMediaFile,
  type SocialMentionCandidate,
  type SocialPostMediaItem,
} from '../../../lib/adapters/social.adapter';
import { useMessenger } from './messenger-context.store';
import {
  errMsg,
  formatShortTime,
  QUICK_EMOJIS,
  type ChatBubbleTheme,
} from './messenger.utils';

export function FloatingChatWindow({ conversation }: { conversation: ChatConversationItem }) {
  const ctx = useMessenger()!;
  const me = ctx.me!;

  const [messages, setMessages] = React.useState<ChatMessageItem[]>([]);
  const [members, setMembers] = React.useState<ChatMemberItem[]>(conversation.members);
  const [loading, setLoading] = React.useState(true);
  const [draft, setDraft] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [pendingMedia, setPendingMedia] = React.useState<SocialPostMediaItem | null>(null);
  const [typingNames, setTypingNames] = React.useState<Record<string, string>>({});
  const [theme, setTheme] = React.useState<ChatBubbleTheme>('blue');
  const [showAddMember, setShowAddMember] = React.useState(false);
  const [addMemberQuery, setAddMemberQuery] = React.useState('');
  const [addMemberResults, setAddMemberResults] = React.useState<SocialMentionCandidate[]>([]);
  const [confirmClear, setConfirmClear] = React.useState(false);
  const [lightboxItems, setLightboxItems] = React.useState<SocialPostMediaItem[] | null>(null);

  const formRef = React.useRef<HTMLFormElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const latestMsgRef = React.useRef<HTMLDivElement>(null);
  const emojiPanelRef = React.useRef<HTMLDivElement>(null);
  const socketRef = React.useRef<Socket | null>(null);
  const typingTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputId = React.useId();
  const emojiPopoverId = React.useId();
  const [emojiFallbackOpen, setEmojiFallbackOpen] = React.useState(false);

  const supportsNativePopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

  function closeEmojiPanel() {
    if (supportsNativePopover) {
      try {
        (emojiPanelRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null)?.hidePopover?.();
      } catch {
        /* ignore if closed */
      }
    }
    setEmojiFallbackOpen(false);
  }

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    void listChatMessages(conversation.id, { limit: 60 })
      .then((res) => {
        if (!active) return;
        setMessages(res.messages);
        setMembers(res.members);
        void markChatRead(conversation.id)
          .then(() => ctx.refreshConversations(false))
          .catch(() => {
            /* non-blocking */
          });
      })
      .catch((err) => {
        if (active) toast.error(errMsg(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [conversation.id]);

  // Connect window socket room for live messages, typing, revokes, read receipts
  React.useEffect(() => {
    const socket = connectSocialChatSocket();
    if (!socket) return;
    socketRef.current = socket;

    const onConnect = () => {
      socket.emit('chat:join', { conversationId: conversation.id });
    };
    const onMessageCreated = (payload: { conversationId: string; message: ChatMessageItem }) => {
      if (payload.conversationId !== conversation.id) return;
      setMessages((prev) =>
        prev.some((m) => m.id === payload.message.id) ? prev : [...prev, payload.message],
      );
      if (payload.message.senderId !== me.id) {
        void markChatRead(conversation.id).catch(() => {
          /* ignore */
        });
      }
    };
    const onMessageRevoked = (payload: {
      conversationId: string;
      messageId: string;
      revokedAt: string;
    }) => {
      if (payload.conversationId !== conversation.id) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.messageId
            ? { ...m, content: '', media: null, revoked: true, revokedAt: payload.revokedAt }
            : m,
        ),
      );
    };
    const onMessageHidden = (payload: { conversationId: string; messageId: string }) => {
      if (payload.conversationId !== conversation.id) return;
      setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
    };
    const onCleared = (payload: { conversationId: string }) => {
      if (payload.conversationId === conversation.id) setMessages([]);
    };
    const onRead = (payload: { conversationId: string; userId: string; lastReadAt: string }) => {
      if (payload.conversationId !== conversation.id) return;
      setMembers((prev) =>
        prev.map((m) => (m.userId === payload.userId ? { ...m, lastReadAt: payload.lastReadAt } : m)),
      );
    };
    const onTyping = (payload: {
      conversationId: string;
      userId: string;
      userName: string;
      typing: boolean;
    }) => {
      if (payload.conversationId !== conversation.id || payload.userId === me.id) return;
      setTypingNames((prev) => {
        const next = { ...prev };
        if (payload.typing) next[payload.userId] = payload.userName;
        else delete next[payload.userId];
        return next;
      });
    };

    socket.on('connect', onConnect);
    if (socket.connected) onConnect();
    socket.on('chat:message_created', onMessageCreated);
    socket.on('chat:message_revoked', onMessageRevoked);
    socket.on('chat:message_hidden', onMessageHidden);
    socket.on('chat:conversation_cleared', onCleared);
    socket.on('chat:read', onRead);
    socket.on('chat:typing', onTyping);

    return () => {
      socket.emit('chat:leave', { conversationId: conversation.id });
      socket.off('connect', onConnect);
      socket.off('chat:message_created', onMessageCreated);
      socket.off('chat:message_revoked', onMessageRevoked);
      socket.off('chat:message_hidden', onMessageHidden);
      socket.off('chat:conversation_cleared', onCleared);
      socket.off('chat:read', onRead);
      socket.off('chat:typing', onTyping);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [conversation.id, me.id]);

  // Modern Web Guidance: scroll-target-on-load fallback when native CSS scroll-initial-target is unavailable
  React.useEffect(() => {
    const el = latestMsgRef.current;
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const supportsNative =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('scroll-initial-target', 'nearest');
    if (!supportsNative || messages.length > 0) {
      el.scrollIntoView({ behavior: 'instant', block: 'end' });
    }
  }, [messages.length, conversation.id]);

  React.useEffect(() => {
    if (!showAddMember) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchSocialMentions(addMemberQuery.trim()).then((items) => {
        if (cancelled) return;
        const memberSet = new Set(members.map((m) => m.userId));
        setAddMemberResults(items.filter((u) => !memberSet.has(u.id)));
      });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showAddMember, addMemberQuery, members]);

  function emitTyping(typing: boolean) {
    if (!socketRef.current?.connected) return;
    socketRef.current.emit('chat:typing', { conversationId: conversation.id, typing });
  }

  function handleDraftChange(val: string) {
    setDraft(val);
    emitTyping(val.trim().length > 0);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => emitTyping(false), 1800);
  }

  async function sendPayload(contentText: string, media: SocialPostMediaItem | null) {
    if (sending) return;
    const text = contentText.trim();
    if (!text && !media) return;
    setSending(true);
    emitTyping(false);
    try {
      const created = await sendChatMessage(conversation.id, {
        content: text,
        mediaId: media?.id ?? null,
      });
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      ctx.upsertMessageInCache(created);
      if (media === pendingMedia) setPendingMedia(null);
      if (contentText === draft) setDraft('');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSending(false);
    }
  }

  async function handleFilePicked(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadSocialMediaFile(file);
      setPendingMedia(uploaded);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteForMe(msg: ChatMessageItem) {
    try {
      await deleteChatMessage(msg.id, 'for_me');
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      toast.success('Đã xóa tin nhắn ở phía bạn');
      void ctx.refreshConversations(false);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  async function handleRevokeEveryone(msg: ChatMessageItem) {
    try {
      const res = await deleteChatMessage(msg.id, 'everyone');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                content: '',
                media: null,
                revoked: true,
                revokedAt: res.revokedAt ?? new Date().toISOString(),
              }
            : m,
        ),
      );
      toast.success('Đã thu hồi tin nhắn với mọi người');
      void ctx.refreshConversations(false);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }

  const latestOwnMsg = React.useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].senderId === me.id) return messages[i];
    }
    return null;
  }, [messages, me.id]);

  const seenByNames = React.useMemo(() => {
    if (!latestOwnMsg) return [];
    const sentAt = new Date(latestOwnMsg.createdAt).getTime();
    return members
      .filter((m) => m.userId !== me.id && m.lastReadAt && new Date(m.lastReadAt).getTime() >= sentAt)
      .map((m) => m.name);
  }, [latestOwnMsg, members, me.id]);

  const headerMenuItems: DropdownMenuOption[] = [
    ...(conversation.type === 'GROUP'
      ? [
          {
            id: 'add-member',
            label: 'Thêm thành viên',
            icon: <UserPlus size={14} strokeWidth={1.6} aria-hidden="true" />,
            onClick: () => setShowAddMember((v) => !v),
          },
        ]
      : []),
    {
      id: 'theme-cycle',
      label: 'Đổi màu bong bóng chat',
      icon: <Palette size={14} strokeWidth={1.6} aria-hidden="true" />,
      onClick: () =>
        setTheme((cur) => (cur === 'blue' ? 'purple' : cur === 'purple' ? 'emerald' : 'blue')),
    },
    {
      id: 'archive',
      label: conversation.archived ? 'Bỏ lưu trữ cuộc trò chuyện' : 'Lưu trữ cuộc trò chuyện',
      icon: conversation.archived ? (
        <ArchiveRestore size={14} strokeWidth={1.6} aria-hidden="true" />
      ) : (
        <Archive size={14} strokeWidth={1.6} aria-hidden="true" />
      ),
      onClick: () => {
        void ctx.setArchivedState(conversation.id, !conversation.archived).then(() => {
          toast.success(
            conversation.archived ? 'Đã bỏ lưu trữ cuộc trò chuyện' : 'Đã lưu trữ cuộc trò chuyện',
          );
        });
      },
    },
    { type: 'divider' },
    {
      id: 'clear',
      label: 'Xóa cuộc trò chuyện',
      icon: <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />,
      variant: 'destructive',
      onClick: () => setConfirmClear(true),
    },
  ];

  const typingList = Object.values(typingNames);

  return (
    <section
      className="qsocial-messenger-win"
      data-theme={theme}
      aria-label={`Trò chuyện với ${conversation.displayName}`}
    >
      <header className="qsocial-messenger-win-head">
        <div className="qsocial-messenger-win-user">
          <div style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
            <Avatar
              name={conversation.displayName}
              src={conversation.avatarUrl ?? undefined}
              size="sm"
              tooltip={false}
            />
            {ctx.socketConnected ? <span className="qsocial-messenger-online-dot" aria-hidden="true" /> : null}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="qsocial-messenger-win-title">{conversation.displayName}</div>
            <div className="qsocial-messenger-win-sub">
              {conversation.type === 'GROUP'
                ? `${members.length} thành viên`
                : ctx.socketConnected
                  ? 'Đang hoạt động'
                  : 'Trò chuyện nội bộ'}
            </div>
          </div>
        </div>

        <div className="qsocial-messenger-win-actions">
          <MoreMenu
            label={`Tùy chọn đoạn chat ${conversation.displayName}`}
            size="sm"
            alignment="end"
            items={headerMenuItems}
          />
          <button
            type="button"
            className="qsocial-messenger-icon-btn"
            aria-label={`Thu nhỏ đoạn chat ${conversation.displayName}`}
            title="Thu nhỏ"
            onClick={() => ctx.minimizeConversation(conversation.id)}
          >
            <Minus size={16} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="qsocial-messenger-icon-btn"
            aria-label={`Đóng đoạn chat ${conversation.displayName}`}
            title="Đóng đoạn chat"
            onClick={() => ctx.closeConversation(conversation.id)}
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </header>

      {showAddMember && conversation.type === 'GROUP' ? (
        <div className="qsocial-messenger-subbar">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <Text as="span" size="sm" weight="medium">
              Thêm vào nhóm
            </Text>
            <button
              type="button"
              className="qsocial-messenger-icon-btn"
              aria-label="Đóng thêm thành viên"
              onClick={() => setShowAddMember(false)}
            >
              <X size={14} />
            </button>
          </div>
          <TextInput
            type="text"
            size="sm"
            width="100%"
            label="Tìm đồng nghiệp thêm vào nhóm"
            isLabelHidden
            placeholder="Tìm đồng nghiệp..."
            value={addMemberQuery}
            onChange={setAddMemberQuery}
          />
          {addMemberResults.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {addMemberResults.slice(0, 5).map((u) => (
                <Button
                  key={u.id}
                  type="button"
                  variant="ghost"
                  size="sm"
                  label={`+ ${u.name}`}
                  onClick={() => {
                    void addChatMembers(conversation.id, [u.id]).then((updated) => {
                      setMembers(updated.members);
                      setAddMemberQuery('');
                      toast.success(`Đã thêm ${u.name} vào nhóm`);
                      void ctx.refreshConversations(false);
                    });
                  }}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        className="qsocial-chat-scroller qsocial-messenger-thread"
        role="log"
        aria-live="polite"
        aria-label={`Tin nhắn với ${conversation.displayName}`}
      >
        {loading ? (
          <div style={{ padding: 12 }}>
            <LoadingSkeleton rows={3} label="Đang tải tin nhắn" />
          </div>
        ) : messages.length === 0 ? (
          <div className="qsocial-messenger-empty">
            <Avatar
              name={conversation.displayName}
              src={conversation.avatarUrl ?? undefined}
              size="lg"
              tooltip={false}
            />
            <Text as="p" size="sm" weight="semibold">
              {conversation.displayName}
            </Text>
            <Text as="p" size="sm" color="secondary">
              Hãy gửi lời chào để bắt đầu trò chuyện.
            </Text>
          </div>
        ) : (
          <div className="qsocial-messenger-msg-list">
            {messages.map((msg, idx) => {
              const isOwn = msg.senderId === me.id;
              const isLatest = idx === messages.length - 1;
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const showTimeDivider =
                !prevMsg ||
                new Date(msg.createdAt).getTime() - new Date(prevMsg.createdAt).getTime() > 15 * 60 * 1000;

              const msgMenuItems: DropdownMenuOption[] = [
                {
                  id: 'delete-for-me',
                  label: 'Xóa phía tôi',
                  icon: <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />,
                  onClick: () => void handleDeleteForMe(msg),
                },
                ...(isOwn && !msg.revoked
                  ? [
                      {
                        id: 'revoke-everyone',
                        label: 'Thu hồi với mọi người',
                        icon: <Undo2 size={14} strokeWidth={1.6} aria-hidden="true" />,
                        variant: 'destructive' as const,
                        onClick: () => void handleRevokeEveryone(msg),
                      },
                    ]
                  : []),
              ];

              return (
                <React.Fragment key={msg.id}>
                  {showTimeDivider ? (
                    <div className="qsocial-messenger-time-divider">{formatShortTime(msg.createdAt)}</div>
                  ) : null}

                  <div
                    ref={isLatest ? latestMsgRef : undefined}
                    className={`qsocial-messenger-row${isOwn ? ' qsocial-messenger-row-own' : ''}${
                      isLatest ? ' qsocial-chat-msg-latest' : ''
                    }`}
                  >
                    {!isOwn ? (
                      <Avatar
                        name={msg.senderName}
                        src={msg.senderAvatarUrl ?? undefined}
                        size="sm"
                        tooltip={false}
                      />
                    ) : null}

                    <div className="qsocial-messenger-bubble-col">
                      {!isOwn && conversation.type === 'GROUP' ? (
                        <span className="qsocial-messenger-sender">{msg.senderName}</span>
                      ) : null}

                      <div
                        className={`qsocial-messenger-bubble${
                          msg.revoked
                            ? ' qsocial-messenger-bubble-revoked'
                            : isOwn
                              ? ' qsocial-messenger-bubble-own'
                              : ''
                        }`}
                        title={formatShortTime(msg.createdAt)}
                      >
                        {msg.revoked ? (
                          <span>Tin nhắn đã được thu hồi</span>
                        ) : (
                          <>
                            {msg.content ? <span>{msg.content}</span> : null}
                            {msg.media ? (
                              msg.media.kind === 'IMAGE' ? (
                                <button
                                  type="button"
                                  className="qsocial-messenger-media-btn"
                                  onClick={() =>
                                    setLightboxItems([
                                      {
                                        ...msg.media!,
                                        postId: null,
                                        albumId: null,
                                        sortOrder: 0,
                                        createdAt: msg.createdAt,
                                      },
                                    ])
                                  }
                                >
                                  <img
                                    src={msg.media.url}
                                    alt={msg.media.fileName}
                                    className="qsocial-messenger-media-img"
                                    loading="lazy"
                                  />
                                </button>
                              ) : msg.media.kind === 'VIDEO' ? (
                                <video
                                  src={msg.media.url}
                                  controls
                                  preload="metadata"
                                  className="qsocial-messenger-media-img"
                                />
                              ) : (
                                <a
                                  href={msg.media.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="qsocial-file-link"
                                >
                                  {msg.media.fileName}
                                </a>
                              )
                            ) : null}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="qsocial-messenger-msg-more">
                      <MoreMenu
                        label="Tùy chọn tin nhắn"
                        size="sm"
                        alignment={isOwn ? 'end' : 'start'}
                        items={msgMenuItems}
                      />
                    </div>
                  </div>
                </React.Fragment>
              );
            })}

            {seenByNames.length > 0 ? (
              <div className="qsocial-messenger-seen">Đã xem bởi {seenByNames.join(', ')}</div>
            ) : latestOwnMsg ? (
              <div className="qsocial-messenger-seen">Đã gửi</div>
            ) : null}

            {typingList.length > 0 ? (
              <div className="qsocial-messenger-typing">{typingList.join(', ')} đang nhập...</div>
            ) : null}
          </div>
        )}
      </div>

      {pendingMedia ? (
        <div className="qsocial-messenger-attach-bar">
          <Text as="span" size="sm">
            Đính kèm: {pendingMedia.fileName}
          </Text>
          <button
            type="button"
            className="qsocial-messenger-icon-btn"
            aria-label="Gỡ tệp đính kèm"
            onClick={() => setPendingMedia(null)}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      <form
        ref={formRef}
        className="qsocial-messenger-foot"
        onSubmit={(e) => {
          e.preventDefault();
          void sendPayload(draft, pendingMedia);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/mp4,video/webm,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
          onChange={handleFilePicked}
          style={{ display: 'none' }}
          aria-label="Đính kèm ảnh hoặc tệp"
        />

        <button
          type="button"
          className="qsocial-messenger-foot-btn"
          aria-label="Đính kèm ảnh hoặc tệp"
          title="Đính kèm ảnh/tệp"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus size={18} strokeWidth={1.7} aria-hidden="true" />
        </button>

        <div className="qsocial-messenger-input-wrap">
          <label htmlFor={inputId} className="qsocial-sr-only">
            Nhập tin nhắn tới {conversation.displayName}
          </label>
          <textarea
            id={inputId}
            className="qsocial-messenger-input"
            rows={1}
            placeholder="Aa"
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
                  return;
                }
                formRef.current?.requestSubmit();
              }
            }}
          />
          <button
            type="button"
            className="qsocial-messenger-foot-btn"
            aria-label="Chọn biểu tượng cảm xúc"
            {...(supportsNativePopover
              ? ({ popoverTarget: emojiPopoverId } as React.ButtonHTMLAttributes<HTMLButtonElement>)
              : {
                  'aria-expanded': emojiFallbackOpen,
                  onClick: () => setEmojiFallbackOpen((open) => !open),
                })}
          >
            <Smile size={17} strokeWidth={1.7} aria-hidden="true" />
          </button>
          <div
            ref={emojiPanelRef}
            id={emojiPopoverId}
            role="group"
            aria-label="Chọn biểu tượng cảm xúc"
            {...(supportsNativePopover ? { popover: 'auto' } : {})}
            className={`qsocial-reaction-popover${
              !supportsNativePopover && emojiFallbackOpen ? ' qsocial-reaction-popover-open' : ''
            }`}
          >
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="qsocial-reaction-option"
                onClick={() => {
                  setDraft((cur) => `${cur}${emoji}`);
                  closeEmojiPanel();
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>

        {draft.trim() || pendingMedia ? (
          <button
            type="submit"
            className="qsocial-messenger-foot-btn qsocial-messenger-send-btn"
            aria-label="Gửi tin nhắn"
            disabled={sending}
          >
            <Send size={17} strokeWidth={1.8} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className="qsocial-messenger-foot-btn qsocial-messenger-send-btn"
            aria-label="Gửi lượt thích nhanh"
            disabled={sending}
            onClick={() => void sendPayload('👍', null)}
          >
            <ThumbsUp size={17} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}
      </form>

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Xóa cuộc trò chuyện"
        description="Toàn bộ lịch sử cuộc trò chuyện này sẽ bị xóa ở phía bạn và không ảnh hưởng tới người khác."
        confirmLabel="Xóa phía tôi"
        destructive
        onConfirm={() => {
          void ctx.clearHistoryState(conversation.id).then(() => {
            setConfirmClear(false);
            toast.success('Đã xóa lịch sử cuộc trò chuyện ở phía bạn');
          });
        }}
      />

      {lightboxItems ? (
        <MediaLightbox
          items={lightboxItems}
          activeIndex={0}
          onClose={() => setLightboxItems(null)}
          onChangeIndex={() => {
            /* single media preview */
          }}
        />
      ) : null}
    </section>
  );
}

/** Floating "Tin nhắn mới" composer popup window (opened by clicking the Compose FAB). */
