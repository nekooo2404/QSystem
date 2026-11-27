import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { applyHttpHardening } from '../src/common/http-hardening';

describe('QSocial Internal Feed, Reactions, Comments & Permissions', () => {
  const runId = randomUUID().slice(0, 8);
  const ownerUrl = process.env.RLS_OWNER_URL || process.env.DATABASE_URL;
  const ownerPrisma = new PrismaClient({ datasources: { db: { url: ownerUrl } } });

  let app: NestExpressApplication;
  let deptId = '';
  let directorId = '';
  let managerId = '';
  let employeeId = '';
  const createdPostIds: string[] = [];

  const password = 'SocialTestPass!2026';
  const directorEmail = `soc-dir-${runId}@qsystem.local`;
  const managerEmail = `soc-mgr-${runId}@qsystem.local`;
  const empEmail = `soc-emp-${runId}@qsystem.local`;

  let directorToken = '';
  let managerToken = '';
  let empToken = '';

  async function loginViaApi(email: string, suiteId: string) {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-test-suite-id', suiteId)
      .send({ email, password })
      .expect(201);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    process.env.TEST_JWT_SECRET ??= 'soc-test-jwt-secret-not-for-prod-use-000';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
    applyHttpHardening(app, { bodyLimit: '64kb' });
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    const passwordHash = await argon2.hash(password);
    const dept = await ownerPrisma.department.create({ data: { name: `Social Dept ${runId}` } });
    deptId = dept.id;

    const dir = await ownerPrisma.user.create({
      data: { email: directorEmail, name: 'Giám đốc Bảng tin', passwordHash, role: 'DIRECTOR' },
    });
    const mgr = await ownerPrisma.user.create({
      data: {
        email: managerEmail,
        name: 'Quản lý Bảng tin',
        passwordHash,
        role: 'MANAGER',
        departmentId: deptId,
        reportsToId: dir.id,
      },
    });
    await ownerPrisma.department.update({ where: { id: deptId }, data: { managerId: mgr.id } });
    const emp = await ownerPrisma.user.create({
      data: {
        email: empEmail,
        name: 'Nhân viên Bảng tin',
        passwordHash,
        role: 'EMPLOYEE',
        departmentId: deptId,
        reportsToId: mgr.id,
      },
    });

    directorId = dir.id;
    managerId = mgr.id;
    employeeId = emp.id;

    directorToken = await loginViaApi(directorEmail, `soc-dir-${runId}`);
    managerToken = await loginViaApi(managerEmail, `soc-mgr-${runId}`);
    empToken = await loginViaApi(empEmail, `soc-emp-${runId}`);
  });

  afterAll(async () => {
    const userIds = [directorId, managerId, employeeId].filter(Boolean);
    if (createdPostIds.length > 0) {
      await ownerPrisma.socialPost.deleteMany({ where: { id: { in: createdPostIds } } });
    }
    if (userIds.length > 0) {
      await ownerPrisma.socialEventRsvp.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.socialEvent.deleteMany({ where: { organizerId: { in: userIds } } });
      await ownerPrisma.socialPollVote.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.socialStoryView.deleteMany({ where: { viewerId: { in: userIds } } });
      await ownerPrisma.socialStory.deleteMany({ where: { authorId: { in: userIds } } });
      await ownerPrisma.socialMessageHidden.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.socialMessage.deleteMany({ where: { senderId: { in: userIds } } });
      await ownerPrisma.socialConversationMember.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.socialConversation.deleteMany({ where: { createdById: { in: userIds } } });
      await ownerPrisma.socialGroupMember.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.socialGroup.deleteMany({ where: { ownerId: { in: userIds } } });
      await ownerPrisma.socialFriendship.deleteMany({
        where: { OR: [{ requesterId: { in: userIds } }, { addresseeId: { in: userIds } }] },
      });
      await ownerPrisma.socialFollow.deleteMany({
        where: { OR: [{ followerId: { in: userIds } }, { followingId: { in: userIds } }] },
      });
      await ownerPrisma.socialPostMedia.deleteMany({ where: { uploaderId: { in: userIds } } });
      await ownerPrisma.socialAlbum.deleteMany({ where: { ownerId: { in: userIds } } });
      await ownerPrisma.socialPostLike.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.socialComment.deleteMany({ where: { authorId: { in: userIds } } });
      await ownerPrisma.socialPost.deleteMany({ where: { authorId: { in: userIds } } });
      await ownerPrisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
      await ownerPrisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await ownerPrisma.department.updateMany({
        where: { managerId: { in: userIds } },
        data: { managerId: null },
      });
      await ownerPrisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (deptId) {
      await ownerPrisma.department.deleteMany({ where: { id: deptId } });
    }
    await ownerPrisma.$disconnect();
    await app.close();
  });

  it('creates posts, blocks EMPLOYEE from pinning, allows MANAGER/DIRECTOR pin & filters feed', async () => {
    const server = app.getHttpServer();

    await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ content: `Bai ghim trai phep ${runId}`, category: 'ANNOUNCEMENT', pinned: true })
      .expect(403);

    const empRes = await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${empToken}`)
      .send({
        content: `Kinh nghiem quy trinh kiem thu ${runId}`,
        category: 'SHARING',
        departmentId: deptId,
      })
      .expect(201);

    const empPostId = empRes.body.post.id as string;
    createdPostIds.push(empPostId);
    expect(empRes.body.post.authorId).toBe(employeeId);
    expect(empRes.body.post.pinned).toBe(false);

    const mgrRes = await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        content: `Thong bao hop giao ban ${runId}`,
        category: 'ANNOUNCEMENT',
        departmentId: deptId,
        pinned: true,
      })
      .expect(201);

    const mgrPostId = mgrRes.body.post.id as string;
    createdPostIds.push(mgrPostId);
    expect(mgrRes.body.post.pinned).toBe(true);

    const filteredRes = await request(server)
      .get('/social/posts')
      .query({ departmentId: deptId, pinnedOnly: 'true', q: runId })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);

    expect(filteredRes.body.items).toHaveLength(1);
    expect(filteredRes.body.items[0].id).toBe(mgrPostId);

    const categoryRes = await request(server)
      .get('/social/posts')
      .query({ category: 'SHARING', q: runId })
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);

    expect(categoryRes.body.items.some((p: { id: string }) => p.id === empPostId)).toBe(true);
  });

  it('toggles likes, adds comments, and enforces author/DIRECTOR permissions on update/delete', async () => {
    const server = app.getHttpServer();

    const createRes = await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ content: `Bai chia se tuong tac ${runId}`, category: 'KUDOS' })
      .expect(201);

    const postId = createRes.body.post.id as string;
    createdPostIds.push(postId);

    const likeOnRes = await request(server)
      .post(`/social/posts/${postId}/like`)
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(201);
    expect(likeOnRes.body.liked).toBe(true);
    expect(likeOnRes.body.post.likeCount).toBe(1);
    expect(likeOnRes.body.post.likedByMe).toBe(true);

    const commentRes = await request(server)
      .post(`/social/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ content: `Chuc mung nhom da hoan thanh ${runId}` })
      .expect(201);
    expect(commentRes.body.post.commentCount).toBe(1);
    expect(commentRes.body.comment.authorId).toBe(managerId);

    const likeOffRes = await request(server)
      .post(`/social/posts/${postId}/like`)
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(201);
    expect(likeOffRes.body.liked).toBe(false);
    expect(likeOffRes.body.post.likeCount).toBe(0);

    // EMPLOYEE cannot pin; MANAGER cannot delete another user's post; DIRECTOR can delete
    await request(server)
      .patch(`/social/posts/${postId}`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ pinned: true })
      .expect(403);

    await request(server)
      .delete(`/social/posts/${postId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(403);

    await request(server)
      .delete(`/social/posts/${postId}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
  });

  it('supports multi-reactions, nested comment replies, hashtags, mentions, and 30-day trash restore/purge', async () => {
    const server = app.getHttpServer();

    const createRes = await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${empToken}`)
      .send({
        content: `Trien khai giai doan 1 #QSystem #TrienKhai ${runId}`,
        category: 'SHARING',
        mentionedUserIds: [managerId],
      })
      .expect(201);

    const postId = createRes.body.post.id as string;
    createdPostIds.push(postId);
    expect(createRes.body.post.hashtags).toEqual(expect.arrayContaining(['qsystem', 'trienkhai']));
    expect(createRes.body.post.mentionedUserIds).toEqual([managerId]);

    // Filter feed by hashtag & list trending hashtags
    const byTag = await request(server)
      .get('/social/posts')
      .query({ hashtag: 'QSystem', q: runId })
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    expect(byTag.body.items.some((p: { id: string }) => p.id === postId)).toBe(true);

    const hashtagsRes = await request(server)
      .get('/social/hashtags')
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    expect(hashtagsRes.body.some((h: { tag: string }) => h.tag === 'qsystem')).toBe(true);

    // Mention search returns employees
    const mentionsRes = await request(server)
      .get('/social/mentions')
      .query({ q: 'Quản lý' })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(mentionsRes.body.some((u: { id: string }) => u.id === managerId)).toBe(true);

    // Multi-reactions: LOVE -> HAHA -> toggle off
    const loveRes = await request(server)
      .post(`/social/posts/${postId}/react`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ type: 'LOVE' })
      .expect(201);
    expect(loveRes.body.reaction).toBe('LOVE');
    expect(loveRes.body.post.myReaction).toBe('LOVE');
    expect(loveRes.body.post.reactionCounts).toEqual({ LOVE: 1 });

    const hahaRes = await request(server)
      .post(`/social/posts/${postId}/react`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ type: 'HAHA' })
      .expect(201);
    expect(hahaRes.body.reaction).toBe('HAHA');
    expect(hahaRes.body.post.reactionCounts).toEqual({ HAHA: 1 });

    const toggleOffRes = await request(server)
      .post(`/social/posts/${postId}/react`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ type: 'HAHA' })
      .expect(201);
    expect(toggleOffRes.body.reaction).toBeNull();
    expect(toggleOffRes.body.post.likeCount).toBe(0);

    // Nested comment reply (and 3rd-level flattening to root)
    const rootCmtRes = await request(server)
      .post(`/social/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ content: 'Binh luan goc' })
      .expect(201);
    const rootCmtId = rootCmtRes.body.comment.id as string;

    const replyRes = await request(server)
      .post(`/social/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ content: 'Phan hoi cap 2', parentId: rootCmtId })
      .expect(201);
    expect(replyRes.body.comment.parentId).toBe(rootCmtId);

    const nestedReplyRes = await request(server)
      .post(`/social/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${directorToken}`)
      .send({ content: 'Phan hoi cap 3 tu dong lam phang', parentId: replyRes.body.comment.id })
      .expect(201);
    expect(nestedReplyRes.body.comment.parentId).toBe(rootCmtId);

    // Soft-delete to 30-day Trash -> hidden from feed -> visible in /social/trash -> restore -> permanent delete
    const trashRes = await request(server)
      .delete(`/social/posts/${postId}`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(trashRes.body.trashed).toBe(true);
    expect(trashRes.body.purgeAt).toBeTruthy();

    const feedAfterTrash = await request(server)
      .get('/social/posts')
      .query({ q: runId })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(feedAfterTrash.body.items.some((p: { id: string }) => p.id === postId)).toBe(false);

    const trashListRes = await request(server)
      .get('/social/trash')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(trashListRes.body.items.some((p: { id: string }) => p.id === postId)).toBe(true);

    const restoreRes = await request(server)
      .post(`/social/posts/${postId}/restore`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(201);
    expect(restoreRes.body.post.id).toBe(postId);
    expect(restoreRes.body.post.deletedAt).toBeNull();

    const permDeleteRes = await request(server)
      .delete(`/social/posts/${postId}?permanent=true`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(permDeleteRes.body.permanent).toBe(true);
  });

  it('supports media presign/upload/stream (local dev fallback), albums, and post media attachment + purge', async () => {
    const server = app.getHttpServer();

    // 1. Create an album
    const albumRes = await request(server)
      .post('/social/albums')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ title: `Album Hoat dong ${runId}`, description: 'Anh su kien noi bo' })
      .expect(201);
    const albumId = albumRes.body.album.id as string;

    // 2. Reject SVG upload (XSS guard)
    await request(server)
      .post('/social/media/presign')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ fileName: 'evil.svg', mimeType: 'image/svg+xml', sizeBytes: 128 })
      .expect(400);

    // 3. Presign PNG image -> upload local bytes -> stream back
    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
    const presignRes = await request(server)
      .post('/social/media/presign')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ fileName: 'team.png', mimeType: 'image/png', sizeBytes: pngBytes.length, albumId })
      .expect(201);
    const mediaId = presignRes.body.media.id as string;
    expect(presignRes.body.provider).toBe('LOCAL');

    await request(server)
      .put(`/social/media/${mediaId}/upload`)
      .set('Authorization', `Bearer ${empToken}`)
      .set('Content-Type', 'image/png')
      .send(pngBytes)
      .expect(200);

    const streamRes = await request(server)
      .get(`/social/media/${mediaId}/content`)
      .expect(200);
    expect(streamRes.headers['content-type']).toContain('image/png');
    expect(streamRes.headers['x-content-type-options']).toBe('nosniff');

    // 4. Create post attaching uploaded media & album
    const postRes = await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${empToken}`)
      .send({
        content: `Anh su kien moi #Album ${runId}`,
        category: 'SHARING',
        mediaIds: [mediaId],
        albumId,
      })
      .expect(201);
    const postId = postRes.body.post.id as string;
    createdPostIds.push(postId);
    expect(postRes.body.post.media).toHaveLength(1);
    expect(postRes.body.post.media[0].id).toBe(mediaId);

    // 5. List albums includes coverUrl & mediaCount
    const albumsRes = await request(server)
      .get('/social/albums')
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    const foundAlbum = albumsRes.body.find((a: { id: string }) => a.id === albumId);
    expect(foundAlbum).toBeTruthy();
    expect(foundAlbum.mediaCount).toBe(1);
    expect(foundAlbum.coverUrl).toContain(mediaId);

    // 6. Permanent delete purges post + local media file
    await request(server)
      .delete(`/social/posts/${postId}?permanent=true`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    await request(server).get(`/social/media/${mediaId}/content`).expect(404);
  });

  it('supports profiles, bio edits, follows, friendships, and FRIENDS/PRIVATE post visibility', async () => {
    const server = app.getHttpServer();

    // Update bio on own profile
    const bioRes = await request(server)
      .patch('/social/profile')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ bio: `Ky su phan mem ${runId}` })
      .expect(200);
    expect(bioRes.body.profile.bio).toBe(`Ky su phan mem ${runId}`);

    // Follow employee as director
    const followOn = await request(server)
      .post(`/social/users/${employeeId}/follow`)
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(201);
    expect(followOn.body.following).toBe(true);
    expect(followOn.body.followerCount).toBe(1);

    // Create PRIVATE and FRIENDS posts as employee
    const privatePostRes = await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ content: `Ghi chu rieng tu ${runId}`, category: 'SHARING', visibility: 'PRIVATE' })
      .expect(201);
    const privatePostId = privatePostRes.body.post.id as string;
    createdPostIds.push(privatePostId);

    const friendsPostRes = await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ content: `Chia se ban be ${runId}`, category: 'SHARING', visibility: 'FRIENDS' })
      .expect(201);
    const friendsPostId = friendsPostRes.body.post.id as string;
    createdPostIds.push(friendsPostId);

    // Before friendship: director cannot see PRIVATE or FRIENDS posts; employee sees both
    const dirBefore = await request(server)
      .get('/social/posts')
      .query({ q: runId })
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    expect(dirBefore.body.items.some((p: { id: string }) => p.id === privatePostId)).toBe(false);
    expect(dirBefore.body.items.some((p: { id: string }) => p.id === friendsPostId)).toBe(false);

    const empOwn = await request(server)
      .get('/social/posts')
      .query({ q: runId })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(empOwn.body.items.some((p: { id: string }) => p.id === privatePostId)).toBe(true);
    expect(empOwn.body.items.some((p: { id: string }) => p.id === friendsPostId)).toBe(true);

    // Director sends friend request -> employee accepts -> director now sees FRIENDS post (still NOT PRIVATE!)
    const reqRes = await request(server)
      .post(`/social/friends/request/${employeeId}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(201);
    const friendshipId = reqRes.body.friendship.id as string;

    await request(server)
      .post(`/social/friends/${friendshipId}/respond`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ action: 'ACCEPT' })
      .expect(201);

    const dirAfter = await request(server)
      .get('/social/posts')
      .query({ q: runId, followingOnly: 'true' })
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    expect(dirAfter.body.items.some((p: { id: string }) => p.id === friendsPostId)).toBe(true);
    expect(dirAfter.body.items.some((p: { id: string }) => p.id === privatePostId)).toBe(false);

    const profRes = await request(server)
      .get(`/social/profiles/${employeeId}`)
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    expect(profRes.body.isFollowedByMe).toBe(true);
    expect(profRes.body.friendshipStatus).toBe('ACCEPTED');
    expect(profRes.body.friendCount).toBe(1);
  });

  it('scopes PRIVATE group posts strictly to active group members (even hiding from non-member DIRECTOR)', async () => {
    const server = app.getHttpServer();

    // Manager creates a PRIVATE group
    const groupRes = await request(server)
      .post('/social/groups')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        name: `Nhom Du An Mat ${runId}`,
        description: 'Chi thanh vien du an moi xem duoc',
        privacy: 'PRIVATE',
      })
      .expect(201);
    const groupId = groupRes.body.group.id as string;
    expect(groupRes.body.group.myRole).toBe('ADMIN');

    // Manager posts inside the PRIVATE group with a secret hashtag
    const secretTag = `bimat${runId.toLowerCase()}`;
    const postRes = await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        content: `Ke hoach noi bo nhom #${secretTag} ${runId}`,
        category: 'SHARING',
        groupId,
      })
      .expect(201);
    const groupPostId = postRes.body.post.id as string;
    createdPostIds.push(groupPostId);

    // Non-member Employee and even non-member Director CANNOT see the post on feed, hashtags, or group feed
    const dirFeed = await request(server)
      .get('/social/posts')
      .query({ q: runId })
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    expect(dirFeed.body.items.some((p: { id: string }) => p.id === groupPostId)).toBe(false);

    const dirTags = await request(server)
      .get('/social/hashtags')
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    expect(dirTags.body.some((h: { tag: string }) => h.tag === secretTag)).toBe(false);

    await request(server)
      .get('/social/posts')
      .query({ groupId })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(403);

    // Employee requests to join PRIVATE group -> PENDING -> still cannot view posts
    const joinRes = await request(server)
      .post(`/social/groups/${groupId}/join`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(201);
    expect(joinRes.body.status).toBe('PENDING');

    const groupBeforeApprove = await request(server)
      .get(`/social/groups/${groupId}`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(groupBeforeApprove.body.canViewPosts).toBe(false);

    // Manager approves Employee -> Employee NOW sees the private group post on their main feed!
    await request(server)
      .post(`/social/groups/${groupId}/members/${employeeId}/respond`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ action: 'APPROVE' })
      .expect(201);

    const empFeedAfter = await request(server)
      .get('/social/posts')
      .query({ q: runId })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(empFeedAfter.body.items.some((p: { id: string }) => p.id === groupPostId)).toBe(true);
  });

  it('supports 1-1 & group chat, delete-for-me, revoke-for-everyone, archive, and clear-history isolation', async () => {
    const server = app.getHttpServer();

    // 1. Manager starts a 1-1 DM with Employee (idempotent directKey)
    const dm1 = await request(server)
      .post('/social/chat/conversations')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ type: 'DIRECT', memberIds: [employeeId] })
      .expect(201);
    const convId = dm1.body.id as string;

    const dm1Again = await request(server)
      .post('/social/chat/conversations')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ type: 'DIRECT', memberIds: [managerId] })
      .expect(201);
    expect(dm1Again.body.id).toBe(convId);

    // Non-member Director is strictly blocked from reading DM messages
    await request(server)
      .get(`/social/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(403);

    // 2. Manager sends 2 messages
    const m1 = await request(server)
      .post(`/social/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ content: `Tin nhan 1 ${runId}` })
      .expect(201);
    const m2 = await request(server)
      .post(`/social/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ content: `Tin nhan 2 ${runId}` })
      .expect(201);

    // 3. Employee deletes m1 "Xóa phía tôi" (for_me) -> hidden for Employee, still visible for Manager
    await request(server)
      .delete(`/social/chat/messages/${m1.body.id}`)
      .query({ mode: 'for_me' })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);

    const empMsgsAfterHide = await request(server)
      .get(`/social/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(empMsgsAfterHide.body.messages.some((m: { id: string }) => m.id === m1.body.id)).toBe(false);
    expect(empMsgsAfterHide.body.messages.some((m: { id: string }) => m.id === m2.body.id)).toBe(true);

    const mgrMsgsAfterHide = await request(server)
      .get(`/social/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(mgrMsgsAfterHide.body.messages.some((m: { id: string }) => m.id === m1.body.id)).toBe(true);

    // 4. Employee cannot revoke Manager's message for everyone (403); Manager CAN revoke m2 for everyone
    await request(server)
      .delete(`/social/chat/messages/${m2.body.id}`)
      .query({ mode: 'everyone' })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(403);

    await request(server)
      .delete(`/social/chat/messages/${m2.body.id}`)
      .query({ mode: 'everyone' })
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);

    const empMsgsAfterRevoke = await request(server)
      .get(`/social/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    const revokedMsg = empMsgsAfterRevoke.body.messages.find(
      (m: { id: string }) => m.id === m2.body.id,
    );
    expect(revokedMsg?.revoked).toBe(true);
    expect(revokedMsg?.content).toBe('');

    // 5. Archive conversation hides from main inbox without deleting data
    await request(server)
      .patch(`/social/chat/conversations/${convId}/archive`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ archived: true })
      .expect(200);

    const empInbox = await request(server)
      .get('/social/chat/conversations')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(empInbox.body.some((c: { id: string }) => c.id === convId)).toBe(false);

    const empArchived = await request(server)
      .get('/social/chat/conversations')
      .query({ archived: 'true' })
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(empArchived.body.some((c: { id: string }) => c.id === convId)).toBe(true);

    // Unarchive back to inbox
    await request(server)
      .patch(`/social/chat/conversations/${convId}/archive`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ archived: false })
      .expect(200);

    // 6. Clear conversation history ("Xóa cuộc trò chuyện") removes history ONLY for Manager, not Employee
    await request(server)
      .delete(`/social/chat/conversations/${convId}/history`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);

    const mgrMsgsAfterClear = await request(server)
      .get(`/social/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(mgrMsgsAfterClear.body.messages).toHaveLength(0);

    const empMsgsAfterMgrClear = await request(server)
      .get(`/social/chat/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    expect(empMsgsAfterMgrClear.body.messages.length).toBeGreaterThan(0);

    // 7. Group chat + adding a 3rd member
    const grp = await request(server)
      .post('/social/chat/conversations')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ type: 'GROUP', title: `Nhom Chat ${runId}`, memberIds: [employeeId] })
      .expect(201);
    expect(grp.body.type).toBe('GROUP');
    expect(grp.body.members).toHaveLength(2);

    const grpExpanded = await request(server)
      .post(`/social/chat/conversations/${grp.body.id}/members`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ memberIds: [directorId] })
      .expect(201);
    expect(grpExpanded.body.members).toHaveLength(3);
  });

  it('supports Phase 6 Stories 24h, Post Polls voting, Internal Events RSVP & Colleague Birthdays', async () => {
    const server = app.getHttpServer();

    // 1. Stories 24h: Manager creates story -> Employee views -> viewCount increments -> Manager deletes
    const storyRes = await request(server)
      .post('/social/stories')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ caption: `Khoanh khac ${runId}`, background: 'purple' })
      .expect(201);
    const storyId = storyRes.body.id as string;
    expect(storyRes.body.viewedByMe).toBe(true);

    const empStories = await request(server)
      .get('/social/stories')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
    const targetStory = empStories.body.find((s: { id: string }) => s.id === storyId);
    expect(targetStory?.viewedByMe).toBe(false);

    const viewRes = await request(server)
      .post(`/social/stories/${storyId}/view`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(201);
    expect(viewRes.body.viewCount).toBe(1);

    await request(server)
      .delete(`/social/stories/${storyId}`)
      .set('Authorization', `Bearer ${empToken}`)
      .expect(403);

    await request(server)
      .delete(`/social/stories/${storyId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);

    // 2. Post with Poll & single-choice vote switching
    const pollPostRes = await request(server)
      .post('/social/posts')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        content: `Binh chon dia diem teambuilding ${runId}`,
        category: 'QUESTION',
        poll: {
          question: 'Chon dia diem Teambuilding Q4?',
          options: ['Da Nang', 'Phu Quoc', 'Da Lat'],
          allowMultiple: false,
        },
      })
      .expect(201);
    const pollPostId = pollPostRes.body.post.id as string;
    createdPostIds.push(pollPostId);
    const poll = pollPostRes.body.post.poll;
    expect(poll.options).toHaveLength(3);

    const vote1 = await request(server)
      .post(`/social/polls/${poll.id}/vote`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ optionId: poll.options[0].id })
      .expect(201);
    expect(vote1.body.totalVotes).toBe(1);
    expect(vote1.body.myOptionIds).toEqual([poll.options[0].id]);

    // Switching vote in single-choice poll replaces previous choice
    const vote2 = await request(server)
      .post(`/social/polls/${poll.id}/vote`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ optionId: poll.options[1].id })
      .expect(201);
    expect(vote2.body.totalVotes).toBe(1);
    expect(vote2.body.myOptionIds).toEqual([poll.options[1].id]);

    // 3. Internal Event & RSVP
    const startsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const evRes = await request(server)
      .post('/social/events')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        title: `Townhall Quy 4 ${runId}`,
        location: 'Phong hop tang 5',
        startsAt,
      })
      .expect(201);
    const eventId = evRes.body.id as string;
    expect(evRes.body.goingCount).toBe(1);

    const rsvpRes = await request(server)
      .post(`/social/events/${eventId}/rsvp`)
      .set('Authorization', `Bearer ${empToken}`)
      .send({ status: 'INTERESTED' })
      .expect(201);
    expect(rsvpRes.body.goingCount).toBe(1);
    expect(rsvpRes.body.interestedCount).toBe(1);
    expect(rsvpRes.body.myRsvp).toBe('INTERESTED');

    // 4. Colleague Birthdays: set Employee birthDate to today -> shows up with isToday=true
    const todayIso = new Date().toISOString().slice(0, 10);
    const birthDateToday = `1995-${todayIso.slice(5)}`;
    await request(server)
      .patch('/social/profile')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ birthDate: birthDateToday })
      .expect(200);

    const bdayRes = await request(server)
      .get('/social/birthdays')
      .set('Authorization', `Bearer ${directorToken}`)
      .expect(200);
    const empBday = bdayRes.body.find((b: { userId: string }) => b.userId === employeeId);
    expect(empBday?.isToday).toBe(true);
    expect(empBday?.daysUntil).toBe(0);
  });
});

