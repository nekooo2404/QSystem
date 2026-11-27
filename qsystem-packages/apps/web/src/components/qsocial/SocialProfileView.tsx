'use client';

import * as React from 'react';
import NextLink from 'next/link';
import { ArrowLeft, Check, Edit3, MessageCircle, UserCheck, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { EmptyState, ErrorState, LoadingSkeleton, toast } from '../ui';
import {
  formatSocialVisibility,
  getSocialProfile,
  listSocialPosts,
  removeSocialFriend,
  respondSocialFriendRequest,
  sendSocialFriendRequest,
  toggleSocialFollow,
  updateSocialProfile,
  type SocialPostItem,
  type SocialPostMediaItem,
  type SocialProfileItem,
} from '../../lib/adapters/social.adapter';
import { createChatConversation } from '../../lib/adapters/social-chat.adapter';
import { formatRole } from '../../lib/adapters/notifications.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { MediaGallery } from './MediaGallery';
import { MediaLightbox } from './MediaLightbox';
import { useMessenger } from './MessengerDock';
import { RichPostContent } from './RichPostContent';
import { qsocialStyles } from './qsocial.styles';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

export interface SocialProfileViewProps {
  userId: string;
  me: MeResponse;
}

export function SocialProfileView({ userId, me }: SocialProfileViewProps) {
  const messenger = useMessenger();
  const [profile, setProfile] = React.useState<SocialProfileItem | null>(null);
  const [posts, setPosts] = React.useState<SocialPostItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [editingBio, setEditingBio] = React.useState(false);
  const [bioDraft, setBioDraft] = React.useState('');
  const [savingBio, setSavingBio] = React.useState(false);
  const [busyAction, setBusyAction] = React.useState(false);
  const [lightboxState, setLightboxState] = React.useState<{
    items: SocialPostMediaItem[];
    index: number;
  } | null>(null);

  const isOwnProfile = me.id === userId;

  const loadAll = React.useCallback(() => {
    setLoading(true);
    setLoadError(null);
    void Promise.all([
      getSocialProfile(userId),
      listSocialPosts({ authorId: userId, pageSize: 30 }),
    ]).then(
      ([prof, timeline]) => {
        setProfile(prof);
        setBioDraft(prof.bio ?? '');
        setPosts(timeline);
        setLoading(false);
      },
      (err) => {
        setLoadError(errMsg(err));
        setLoading(false);
      },
    );
  }, [userId]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSaveBio(event: React.FormEvent) {
    event.preventDefault();
    if (savingBio) return;
    setSavingBio(true);
    try {
      const updated = await updateSocialProfile({ bio: bioDraft.trim() || null });
      setProfile(updated);
      setEditingBio(false);
      toast.success('Đã cập nhật giới thiệu trang cá nhân');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingBio(false);
    }
  }

  async function handleToggleFollow() {
    if (!profile || busyAction) return;
    setBusyAction(true);
    try {
      const res = await toggleSocialFollow(profile.id);
      setProfile((cur) =>
        cur ? { ...cur, isFollowedByMe: res.following, followerCount: res.followerCount } : cur,
      );
      toast.success(res.following ? `Đã theo dõi ${profile.name}` : `Đã bỏ theo dõi ${profile.name}`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSendFriend() {
    if (!profile || busyAction) return;
    setBusyAction(true);
    try {
      await sendSocialFriendRequest(profile.id);
      const fresh = await getSocialProfile(profile.id);
      setProfile(fresh);
      toast.success('Đã gửi lời mời kết bạn');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRespondFriend(action: 'ACCEPT' | 'DECLINE') {
    if (!profile?.friendshipId || busyAction) return;
    setBusyAction(true);
    try {
      await respondSocialFriendRequest(profile.friendshipId, action);
      const fresh = await getSocialProfile(profile.id);
      setProfile(fresh);
      toast.success(action === 'ACCEPT' ? 'Đã chấp nhận lời mời kết bạn' : 'Đã từ chối lời mời kết bạn');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRemoveFriend() {
    if (!profile || busyAction) return;
    setBusyAction(true);
    try {
      await removeSocialFriend(profile.id);
      const fresh = await getSocialProfile(profile.id);
      setProfile(fresh);
      toast.info('Đã cập nhật trạng thái kết bạn');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  if (loading) {
    return <LoadingSkeleton rows={4} label="Đang tải trang cá nhân" />;
  }

  if (loadError || !profile) {
    return (
      <ErrorState
        title="Không tải được trang cá nhân"
        description={loadError ?? 'Không tìm thấy hồ sơ đồng nghiệp.'}
        onRetry={loadAll}
      />
    );
  }

  return (
    <div {...stylex.props(qsocialStyles.page)}>
      <div>
        <Button
          as={NextLink}
          href="/social"
          variant="ghost"
          size="sm"
          label="Quay lại bảng tin"
          icon={<ArrowLeft size={15} strokeWidth={1.6} aria-hidden="true" />}
        />
      </div>

      <Card padding={0} xstyle={qsocialStyles.postCard}>
        <div {...stylex.props(qsocialStyles.profileCover)}>
          {profile.coverUrl ? (
            <img src={profile.coverUrl} alt="" {...stylex.props(qsocialStyles.profileCoverImg)} />
          ) : null}
        </div>
        <div {...stylex.props(qsocialStyles.profileBody)}>
          <div {...stylex.props(qsocialStyles.profileHeaderRow)}>
            <div {...stylex.props(qsocialStyles.profileIdentity)}>
              <Avatar name={profile.name} src={profile.avatarUrl ?? undefined} size="lg" tooltip={false} />
              <div {...stylex.props(qsocialStyles.postAuthorMeta)}>
                <Heading level={1}>{profile.name}</Heading>
                <div {...stylex.props(qsocialStyles.profileBadges)}>
                  <Badge label={formatRole(profile.role)} variant="neutral" />
                  {profile.departmentName ? (
                    <Text as="span" size="sm" color="secondary">
                      {profile.departmentName}
                    </Text>
                  ) : null}
                </div>
              </div>
            </div>

            <div {...stylex.props(qsocialStyles.profileActions)}>
              {isOwnProfile ? (
                <Button
                  variant="secondary"
                  size="sm"
                  label={editingBio ? 'Đóng' : 'Chỉnh sửa giới thiệu'}
                  icon={<Edit3 size={15} strokeWidth={1.6} aria-hidden="true" />}
                  onClick={() => setEditingBio((v) => !v)}
                />
              ) : (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    isDisabled={busyAction}
                    label="Nhắn tin"
                    icon={<MessageCircle size={15} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => {
                      if (!profile) return;
                      setBusyAction(true);
                      if (messenger) {
                        void messenger
                          .openDirectWithUser(profile.id)
                          .catch((err) => toast.error(errMsg(err)))
                          .finally(() => setBusyAction(false));
                        return;
                      }
                      void createChatConversation({ type: 'DIRECT', memberIds: [profile.id] })
                        .then(() => {
                          toast.success(`Đã mở đoạn chat với ${profile.name}`);
                        })
                        .catch((err) => {
                          toast.error(errMsg(err));
                        })
                        .finally(() => setBusyAction(false));
                    }}
                  />
                  <Button
                    variant={profile.isFollowedByMe ? 'secondary' : 'primary'}
                    size="sm"
                    isDisabled={busyAction}
                    label={profile.isFollowedByMe ? 'Đang theo dõi' : 'Theo dõi'}
                    icon={
                      profile.isFollowedByMe ? (
                        <UserCheck size={15} strokeWidth={1.6} aria-hidden="true" />
                      ) : (
                        <UserPlus size={15} strokeWidth={1.6} aria-hidden="true" />
                      )
                    }
                    onClick={() => void handleToggleFollow()}
                  />
                  {profile.friendshipStatus === 'NONE' ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      isDisabled={busyAction}
                      label="Kết bạn"
                      icon={<Users size={15} strokeWidth={1.6} aria-hidden="true" />}
                      onClick={() => void handleSendFriend()}
                    />
                  ) : profile.friendshipStatus === 'PENDING_SENT' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      isDisabled={busyAction}
                      label="Hủy lời mời"
                      icon={<X size={15} strokeWidth={1.6} aria-hidden="true" />}
                      onClick={() => void handleRemoveFriend()}
                    />
                  ) : profile.friendshipStatus === 'PENDING_RECEIVED' ? (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        isDisabled={busyAction}
                        label="Chấp nhận kết bạn"
                        icon={<Check size={15} strokeWidth={1.6} aria-hidden="true" />}
                        onClick={() => void handleRespondFriend('ACCEPT')}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        isDisabled={busyAction}
                        label="Từ chối"
                        icon={<X size={15} strokeWidth={1.6} aria-hidden="true" />}
                        onClick={() => void handleRespondFriend('DECLINE')}
                      />
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      isDisabled={busyAction}
                      label="Hủy kết bạn"
                      icon={<UserMinus size={15} strokeWidth={1.6} aria-hidden="true" />}
                      onClick={() => void handleRemoveFriend()}
                    />
                  )}
                </>
              )}
            </div>
          </div>

          {editingBio ? (
            <form onSubmit={(e) => void handleSaveBio(e)} {...stylex.props(qsocialStyles.bioForm)}>
              <TextArea
                label="Giới thiệu bản thân"
                rows={2}
                width="100%"
                placeholder="Viết vài dòng giới thiệu công việc và chuyên môn của bạn"
                value={bioDraft}
                onChange={setBioDraft}
              />
              <div {...stylex.props(qsocialStyles.profileActions)}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  label="Hủy"
                  onClick={() => {
                    setBioDraft(profile.bio ?? '');
                    setEditingBio(false);
                  }}
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={savingBio}
                  label="Lưu giới thiệu"
                />
              </div>
            </form>
          ) : profile.bio ? (
            <Text as="p" size="base" color="secondary" xstyle={qsocialStyles.postBody}>
              {profile.bio}
            </Text>
          ) : null}

          <div {...stylex.props(qsocialStyles.profileStats)}>
            <Text as="span" size="sm" color="secondary" hasTabularNumbers>
              <Text as="span" weight="semibold" color="primary">{profile.postCount}</Text> bài viết
            </Text>
            <Text as="span" size="sm" color="secondary" hasTabularNumbers>
              <Text as="span" weight="semibold" color="primary">{profile.friendCount}</Text> bạn bè
            </Text>
            <Text as="span" size="sm" color="secondary" hasTabularNumbers>
              <Text as="span" weight="semibold" color="primary">{profile.followerCount}</Text> người theo dõi
            </Text>
            <Text as="span" size="sm" color="secondary" hasTabularNumbers>
              <Text as="span" weight="semibold" color="primary">{profile.followingCount}</Text> đang theo dõi
            </Text>
          </div>
        </div>
      </Card>

      <section aria-label="Dòng thời gian" {...stylex.props(qsocialStyles.feed)}>
        <Heading level={2}>Dòng thời gian</Heading>
        {posts.length === 0 ? (
          <EmptyState title="Chưa có bài viết nào hiển thị trên dòng thời gian này." />
        ) : (
          posts.map((post, idx) => (
            <article key={post.id} id={post.id} {...stylex.props(qsocialStyles.postArticle)}>
              <Card padding={5} xstyle={qsocialStyles.postCard}>
                <div {...stylex.props(qsocialStyles.postHead)}>
                  <Avatar name={post.authorName} size={32} tooltip={false} />
                  <div {...stylex.props(qsocialStyles.postAuthorMeta)}>
                    <Text as="span" size="base" weight="medium" color="primary">
                      {post.authorName}
                    </Text>
                    <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                      {[
                        post.departmentName,
                        new Date(post.createdAt).toLocaleDateString('vi-VN'),
                        formatSocialVisibility(post.visibility),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </div>
                </div>
                <Text as="p" size="base" color="primary" xstyle={qsocialStyles.postBodyPlain}>
                  <RichPostContent text={post.content} />
                </Text>
                {Array.isArray(post.media) && post.media.length > 0 ? (
                  <MediaGallery
                    items={post.media}
                    isLeadPost={idx === 0}
                    onOpenLightbox={(items, activeIdx) =>
                      setLightboxState({ items, index: activeIdx })
                    }
                  />
                ) : null}
              </Card>
            </article>
          ))
        )}
      </section>

      <MediaLightbox
        items={lightboxState?.items ?? []}
        activeIndex={lightboxState?.index ?? null}
        onClose={() => setLightboxState(null)}
        onChangeIndex={(nextIndex) =>
          setLightboxState((current) => (current ? { ...current, index: nextIndex } : null))
        }
      />
    </div>
  );
}
