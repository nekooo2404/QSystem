'use client';

import * as React from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  Globe,
  Lock,
  LogOut,
  Send,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as stylex from '@stylexjs/stylex';
import type { MeResponse } from '@qsystem/contracts';
import { EmptyState, ErrorState, LoadingSkeleton, toast } from '../ui';
import {
  addSocialGroupMember,
  createSocialPost,
  deleteSocialGroup,
  getSocialGroup,
  joinSocialGroup,
  leaveSocialGroup,
  listSocialPosts,
  respondSocialGroupJoin,
  searchSocialMentions,
  type SocialGroupDetail,
  type SocialMentionCandidate,
  type SocialPostItem,
  type SocialPostMediaItem,
} from '../../lib/adapters/social.adapter';
import { ApiError } from '../../lib/api/client';
import { humanizeApiError } from '../../lib/errors/humanize';
import { MediaGallery } from './MediaGallery';
import { MediaLightbox } from './MediaLightbox';
import { RichPostContent } from './RichPostContent';
import { qsocialStyles } from './qsocial.styles';

function errMsg(err: unknown): string {
  return humanizeApiError(
    err instanceof ApiError ? err.code : undefined,
    err instanceof ApiError ? err.status : undefined,
  );
}

export interface SocialGroupViewProps {
  groupId: string;
  me: MeResponse;
}

export function SocialGroupView({ groupId, me }: SocialGroupViewProps) {
  const router = useRouter();
  const [group, setGroup] = React.useState<SocialGroupDetail | null>(null);
  const [posts, setPosts] = React.useState<SocialPostItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [busyAction, setBusyAction] = React.useState(false);
  const [memberQuery, setMemberQuery] = React.useState('');
  const [candidates, setCandidates] = React.useState<SocialMentionCandidate[]>([]);
  const [lightboxState, setLightboxState] = React.useState<{
    items: SocialPostMediaItem[];
    index: number;
  } | null>(null);

  const loadGroup = React.useCallback(() => {
    setLoading(true);
    setLoadError(null);
    getSocialGroup(groupId)
      .then(async (detail) => {
        setGroup(detail);
        if (detail.canViewPosts) {
          const feed = await listSocialPosts({ groupId, pageSize: 30 }).catch(() => [] as SocialPostItem[]);
          setPosts(feed);
        } else {
          setPosts([]);
        }
        setLoading(false);
      })
      .catch((err) => {
        setLoadError(errMsg(err));
        setLoading(false);
      });
  }, [groupId]);

  React.useEffect(() => {
    loadGroup();
  }, [loadGroup]);

  React.useEffect(() => {
    const q = memberQuery.trim();
    if (!q || group?.myRole !== 'ADMIN') {
      setCandidates([]);
      return;
    }
    let active = true;
    searchSocialMentions(q)
      .then((items) => {
        if (!active) return;
        const memberSet = new Set(group.members.map((m) => m.userId));
        setCandidates(items.filter((u) => !memberSet.has(u.id)));
      })
      .catch(() => {
        if (active) setCandidates([]);
      });
    return () => {
      active = false;
    };
  }, [memberQuery, group]);

  async function handleJoin() {
    if (!group || busyAction) return;
    setBusyAction(true);
    try {
      const res = await joinSocialGroup(group.id);
      toast.success(
        res.status === 'ACTIVE'
          ? `Đã tham gia nhóm ${group.name}`
          : 'Đã gửi yêu cầu tham gia nhóm riêng tư',
      );
      loadGroup();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleLeave() {
    if (!group || busyAction) return;
    setBusyAction(true);
    try {
      await leaveSocialGroup(group.id);
      toast.info('Đã cập nhật trạng thái thành viên nhóm');
      loadGroup();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteGroup() {
    if (!group || busyAction) return;
    setBusyAction(true);
    try {
      await deleteSocialGroup(group.id);
      toast.success('Đã xóa nhóm');
      router.push('/social?muc=nhom');
    } catch (err) {
      toast.error(errMsg(err));
      setBusyAction(false);
    }
  }

  async function handlePublishGroupPost(event: React.FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || !group || submitting) return;
    setSubmitting(true);
    try {
      const created = await createSocialPost({
        content,
        category: 'SHARING',
        groupId: group.id,
      });
      setPosts((cur) => [created, ...cur]);
      setGroup((cur) => (cur ? { ...cur, postCount: cur.postCount + 1 } : cur));
      setDraft('');
      toast.success('Đã đăng bài viết vào nhóm');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <LoadingSkeleton rows={4} label="Đang tải thông tin nhóm" />;
  }

  if (loadError || !group) {
    return (
      <ErrorState
        title="Không tải được nhóm"
        description={loadError ?? 'Không tìm thấy nhóm nội bộ này.'}
        onRetry={loadGroup}
      />
    );
  }

  const isPrivate = group.privacy === 'PRIVATE';

  return (
    <div {...stylex.props(qsocialStyles.page)}>
      <div>
        <Button
          as={NextLink}
          href="/social?muc=nhom"
          variant="ghost"
          size="sm"
          label="Quay lại danh sách nhóm"
          icon={<ArrowLeft size={15} strokeWidth={1.6} aria-hidden="true" />}
        />
      </div>

      <Card padding={5} xstyle={qsocialStyles.postCard}>
        <div {...stylex.props(qsocialStyles.profileHeaderRow)}>
          <div {...stylex.props(qsocialStyles.postAuthorMeta)}>
            <Heading level={1}>{group.name}</Heading>
            <div {...stylex.props(qsocialStyles.profileBadges)}>
              <Badge
                label={isPrivate ? 'Nhóm riêng tư' : 'Nhóm công khai'}
                variant={isPrivate ? 'warning' : 'neutral'}
              />
              <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                {group.memberCount} thành viên · {group.postCount} bài viết
              </Text>
            </div>
            {group.description ? (
              <Text as="p" size="base" color="secondary" xstyle={qsocialStyles.postBody}>
                {group.description}
              </Text>
            ) : null}
          </div>

          <div {...stylex.props(qsocialStyles.profileActions)}>
            {group.myStatus === 'NONE' ? (
              <Button
                variant="primary"
                size="sm"
                isDisabled={busyAction}
                label={isPrivate ? 'Xin tham gia nhóm' : 'Tham gia nhóm'}
                icon={
                  isPrivate ? (
                    <Lock size={15} strokeWidth={1.6} aria-hidden="true" />
                  ) : (
                    <Globe size={15} strokeWidth={1.6} aria-hidden="true" />
                  )
                }
                onClick={() => void handleJoin()}
              />
            ) : group.myStatus === 'PENDING' ? (
              <Button
                variant="secondary"
                size="sm"
                isDisabled={busyAction}
                label="Hủy yêu cầu tham gia"
                icon={<X size={15} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => void handleLeave()}
              />
            ) : group.myRole === 'ADMIN' && group.ownerId === me.id ? (
              <Button
                variant="ghost"
                size="sm"
                isDisabled={busyAction}
                label="Xóa nhóm"
                icon={<Trash2 size={15} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => void handleDeleteGroup()}
              />
            ) : (
              <Button
                variant="ghost"
                size="sm"
                isDisabled={busyAction}
                label="Rời nhóm"
                icon={<LogOut size={15} strokeWidth={1.6} aria-hidden="true" />}
                onClick={() => void handleLeave()}
              />
            )}
          </div>
        </div>
      </Card>

      {group.myRole === 'ADMIN' ? (
        <Card padding={4} xstyle={qsocialStyles.postCard}>
          <div {...stylex.props(qsocialStyles.feedPanel)}>
            <Heading level={2} xstyle={qsocialStyles.panelTitle}>
              Quản trị thành viên nhóm
            </Heading>

            <div>
              <TextInput
                type="text"
                size="md"
                width="100%"
                label="Thêm đồng nghiệp vào nhóm"
                isLabelHidden
                placeholder="Tìm tên hoặc email đồng nghiệp để thêm vào nhóm"
                value={memberQuery}
                onChange={setMemberQuery}
              />
              {candidates.length > 0 ? (
                <ul aria-label="Kết quả tìm đồng nghiệp" {...stylex.props(qsocialStyles.mentionList)}>
                  {candidates.map((user) => (
                    <li key={user.id}>
                      <button
                        type="button"
                        {...stylex.props(qsocialStyles.mentionBtn)}
                        onClick={() => {
                          void addSocialGroupMember(group.id, user.id).then(() => {
                            setMemberQuery('');
                            setCandidates([]);
                            toast.success(`Đã thêm ${user.name} vào nhóm`);
                            loadGroup();
                          });
                        }}
                      >
                        <UserPlus size={15} strokeWidth={1.6} aria-hidden="true" />
                        <span>{user.name}</span>
                        {user.departmentName ? (
                          <Text as="span" size="sm" color="secondary">
                            · {user.departmentName}
                          </Text>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <div>
              <Text as="p" size="sm" weight="medium" color="primary">
                Thành viên hiện tại ({group.members.length})
              </Text>
              {group.members.map((member) => (
                <div key={member.userId} {...stylex.props(qsocialStyles.friendRow)}>
                  <div {...stylex.props(qsocialStyles.profileIdentity)}>
                    <Avatar name={member.name} src={member.avatarUrl ?? undefined} size={32} tooltip={false} />
                    <Text as="span" size="sm" weight="medium" color="primary">
                      {member.name}
                    </Text>
                  </div>
                  <Text as="span" size="sm" color={member.groupRole === 'ADMIN' ? 'primary' : 'secondary'}>
                    {member.groupRole === 'ADMIN' ? 'Quản trị viên' : 'Thành viên'}
                  </Text>
                </div>
              ))}
            </div>

            {group.pendingRequests.length > 0 ? (
              <div>
                <Text as="p" size="sm" weight="medium" color="primary">
                  Yêu cầu xin tham gia ({group.pendingRequests.length})
                </Text>
                {group.pendingRequests.map((req) => (
                  <div key={req.userId} {...stylex.props(qsocialStyles.friendRow)}>
                    <div {...stylex.props(qsocialStyles.profileIdentity)}>
                      <Avatar name={req.name} src={req.avatarUrl ?? undefined} size={32} tooltip={false} />
                      <Text as="span" size="sm" weight="medium" color="primary">
                        {req.name}
                      </Text>
                    </div>
                    <div {...stylex.props(qsocialStyles.profileActions)}>
                      <Button
                        variant="primary"
                        size="sm"
                        label="Duyệt"
                        icon={<Check size={14} strokeWidth={1.6} aria-hidden="true" />}
                        onClick={() => {
                          void respondSocialGroupJoin(group.id, req.userId, 'APPROVE').then(() => {
                            toast.success(`Đã duyệt ${req.name} vào nhóm`);
                            loadGroup();
                          });
                        }}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        label="Từ chối"
                        icon={<X size={14} strokeWidth={1.6} aria-hidden="true" />}
                        onClick={() => {
                          void respondSocialGroupJoin(group.id, req.userId, 'DECLINE').then(() => {
                            toast.info('Đã từ chối yêu cầu tham gia');
                            loadGroup();
                          });
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      {group.myStatus === 'ACTIVE' ? (
        <Card padding={5} xstyle={qsocialStyles.composerCard}>
          <form onSubmit={(e) => void handlePublishGroupPost(e)}>
            <TextArea
              label="Đăng thảo luận trong nhóm"
              isLabelHidden
              rows={2}
              width="100%"
              placeholder={`Chia sẻ thảo luận trong nhóm ${group.name}`}
              value={draft}
              onChange={setDraft}
            />
            <div {...stylex.props(qsocialStyles.composerFoot)}>
              <div {...stylex.props(qsocialStyles.composerSubmitWrap)}>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  isLoading={submitting}
                  isDisabled={!draft.trim() || submitting}
                  label="Đăng vào nhóm"
                  icon={<Send size={16} strokeWidth={1.5} aria-hidden="true" />}
                />
              </div>
            </div>
          </form>
        </Card>
      ) : null}

      <section aria-label="Bài viết trong nhóm" {...stylex.props(qsocialStyles.feed)}>
        {!group.canViewPosts ? (
          <EmptyState
            title="Nhóm riêng tư — Chỉ thành viên trong nhóm mới xem được các bài viết và thảo luận."
            action={
              group.myStatus === 'NONE' ? (
                <Button
                  variant="primary"
                  size="sm"
                  label="Xin tham gia nhóm"
                  icon={<Users size={15} strokeWidth={1.6} aria-hidden="true" />}
                  onClick={() => void handleJoin()}
                />
              ) : undefined
            }
          />
        ) : posts.length === 0 ? (
          <EmptyState title="Chưa có bài viết nào trong nhóm này." />
        ) : (
          posts.map((post, idx) => (
            <article key={post.id} id={post.id} {...stylex.props(qsocialStyles.postArticle)}>
              <Card padding={5} xstyle={qsocialStyles.postCard}>
                <div {...stylex.props(qsocialStyles.postHead)}>
                  <Avatar name={post.authorName} size={32} tooltip={false} />
                  <div {...stylex.props(qsocialStyles.postAuthorMeta)}>
                    <NextLink
                      href={`/social/profile/${encodeURIComponent(post.authorId)}`}
                      {...stylex.props(qsocialStyles.authorLink)}
                    >
                      {post.authorName}
                    </NextLink>
                    <Text as="span" size="sm" color="secondary" hasTabularNumbers>
                      {new Date(post.createdAt).toLocaleDateString('vi-VN')}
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
