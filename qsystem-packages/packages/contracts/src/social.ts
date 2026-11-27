import { z } from 'zod';

/** Internal company social post topics stored as stable DB keys. */
export const SocialCategorySchema = z.enum(['ANNOUNCEMENT', 'SHARING', 'KUDOS', 'QUESTION']);
export type SocialCategory = z.infer<typeof SocialCategorySchema>;

/** Visibility scope for QSocial posts. */
export const SocialPostVisibilitySchema = z.enum(['COMPANY', 'DEPARTMENT', 'FRIENDS', 'PRIVATE']);
export type SocialPostVisibility = z.infer<typeof SocialPostVisibilitySchema>;

/** Privacy level for QSocial groups. */
export const SocialGroupPrivacySchema = z.enum(['PUBLIC', 'PRIVATE']);
export type SocialGroupPrivacy = z.infer<typeof SocialGroupPrivacySchema>;

/** Reaction types supported on QSocial posts. */
export const SocialReactionTypeSchema = z.enum(['LIKE', 'LOVE', 'HAHA', 'WOW', 'SAD', 'ANGRY']);
export type SocialReactionType = z.infer<typeof SocialReactionTypeSchema>;

/** Media attachment kinds supported on QSocial posts & albums. */
export const SocialMediaKindSchema = z.enum(['IMAGE', 'VIDEO', 'FILE']);
export type SocialMediaKind = z.infer<typeof SocialMediaKindSchema>;

export const ReactSocialPostSchema = z.object({
  type: SocialReactionTypeSchema.default('LIKE'),
});
export type ReactSocialPostInput = z.infer<typeof ReactSocialPostSchema>;

export const RespondFriendRequestSchema = z.object({
  action: z.enum(['ACCEPT', 'DECLINE']),
});
export type RespondFriendRequestInput = z.infer<typeof RespondFriendRequestSchema>;

export const UpdateSocialProfileSchema = z.object({
  bio: z.string().trim().max(300).nullable().optional(),
  coverUrl: z.string().trim().max(2048).nullable().optional(),
  birthDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid YYYY-MM-DD date')
    .nullable()
    .optional(),
});
export type UpdateSocialProfileInput = z.infer<typeof UpdateSocialProfileSchema>;

export const CreateSocialGroupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  privacy: SocialGroupPrivacySchema.default('PUBLIC'),
  departmentId: z.string().min(1).nullable().optional(),
  projectId: z.string().min(1).nullable().optional(),
});
export type CreateSocialGroupInput = z.infer<typeof CreateSocialGroupSchema>;

export const AddSocialGroupMemberSchema = z.object({
  userId: z.string().min(1),
});
export type AddSocialGroupMemberInput = z.infer<typeof AddSocialGroupMemberSchema>;

export const RespondGroupJoinSchema = z.object({
  action: z.enum(['APPROVE', 'DECLINE']),
});
export type RespondGroupJoinInput = z.infer<typeof RespondGroupJoinSchema>;

export const PresignSocialMediaSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  sizeBytes: z.coerce.number().int().min(1).max(100 * 1024 * 1024),
  kind: SocialMediaKindSchema.optional(),
  width: z.coerce.number().int().min(1).max(16000).optional(),
  height: z.coerce.number().int().min(1).max(16000).optional(),
  durationSec: z.coerce.number().int().min(0).max(86400).optional(),
  albumId: z.string().min(1).nullable().optional(),
});
export type PresignSocialMediaInput = z.infer<typeof PresignSocialMediaSchema>;

export const CreateSocialAlbumSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(500).optional(),
});
export type CreateSocialAlbumInput = z.infer<typeof CreateSocialAlbumSchema>;

export const CreateSocialPollSchema = z.object({
  question: z.string().trim().min(2).max(200),
  options: z.array(z.string().trim().min(1).max(120)).min(2).max(8),
  allowMultiple: z.boolean().default(false),
  endsAt: z.string().datetime().nullable().optional(),
});
export type CreateSocialPollInput = z.infer<typeof CreateSocialPollSchema>;

export const CreateSocialPostSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  category: SocialCategorySchema.default('SHARING'),
  visibility: SocialPostVisibilitySchema.default('COMPANY'),
  departmentId: z.string().min(1).nullable().optional(),
  groupId: z.string().min(1).nullable().optional(),
  pinned: z.boolean().optional(),
  mentionedUserIds: z.array(z.string().min(1)).max(20).optional(),
  mediaIds: z.array(z.string().min(1)).max(12).optional(),
  albumId: z.string().min(1).nullable().optional(),
  poll: CreateSocialPollSchema.nullable().optional(),
});
export type CreateSocialPostInput = z.infer<typeof CreateSocialPostSchema>;

export const UpdateSocialPostSchema = z.object({
  content: z.string().trim().min(1).max(4000).optional(),
  category: SocialCategorySchema.optional(),
  visibility: SocialPostVisibilitySchema.optional(),
  pinned: z.boolean().optional(),
  mentionedUserIds: z.array(z.string().min(1)).max(20).optional(),
});
export type UpdateSocialPostInput = z.infer<typeof UpdateSocialPostSchema>;

export const CreateSocialCommentSchema = z.object({
  content: z.string().trim().min(1).max(1000),
  parentId: z.string().min(1).nullable().optional(),
  mentionedUserIds: z.array(z.string().min(1)).max(20).optional(),
});
export type CreateSocialCommentInput = z.infer<typeof CreateSocialCommentSchema>;

export const SocialFeedQuerySchema = z.object({
  category: SocialCategorySchema.optional(),
  departmentId: z.string().min(1).optional(),
  groupId: z.string().min(1).optional(),
  authorId: z.string().min(1).optional(),
  hashtag: z.string().trim().min(1).max(64).optional(),
  albumId: z.string().min(1).optional(),
  followingOnly: z.preprocess((v) => v === 'true' || v === true, z.boolean()).optional(),
  pinnedOnly: z.preprocess((v) => v === 'true' || v === true, z.boolean()).optional(),
  q: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type SocialFeedQueryInput = z.infer<typeof SocialFeedQuerySchema>;

/** QSocial Phase 5 — Realtime Chat contracts (1-1 & group, 3 delete modes + archive). */
export const SocialConversationTypeSchema = z.enum(['DIRECT', 'GROUP']);
export type SocialConversationType = z.infer<typeof SocialConversationTypeSchema>;

export const CreateSocialConversationSchema = z.object({
  type: SocialConversationTypeSchema.default('DIRECT'),
  title: z.string().trim().min(1).max(120).optional(),
  memberIds: z.array(z.string().min(1)).min(1).max(50),
});
export type CreateSocialConversationInput = z.infer<typeof CreateSocialConversationSchema>;

export const SendSocialMessageSchema = z
  .object({
    content: z.string().trim().max(4000).default(''),
    mediaId: z.string().min(1).nullable().optional(),
  })
  .refine((val) => val.content.length > 0 || Boolean(val.mediaId), {
    message: 'Message must contain text or a media attachment',
  });
export type SendSocialMessageInput = z.infer<typeof SendSocialMessageSchema>;

export const ArchiveConversationSchema = z.object({
  archived: z.boolean(),
});
export type ArchiveConversationInput = z.infer<typeof ArchiveConversationSchema>;

export const DeleteSocialMessageModeSchema = z.enum(['for_me', 'everyone']);
export type DeleteSocialMessageMode = z.infer<typeof DeleteSocialMessageModeSchema>;

export const AddConversationMembersSchema = z.object({
  memberIds: z.array(z.string().min(1)).min(1).max(30),
});
export type AddConversationMembersInput = z.infer<typeof AddConversationMembersSchema>;

/** QSocial Phase 6 — Stories 24h, Polls, Events (RSVP) & Birthdays. */
export const CreateSocialStorySchema = z
  .object({
    caption: z.string().trim().max(300).optional(),
    background: z.enum(['blue', 'purple', 'sunset', 'emerald', 'dark']).default('blue'),
    mediaId: z.string().min(1).nullable().optional(),
  })
  .refine((v) => Boolean(v.mediaId) || Boolean(v.caption && v.caption.length > 0), {
    message: 'Story must include caption text or a media item',
  });
export type CreateSocialStoryInput = z.infer<typeof CreateSocialStorySchema>;

export const VoteSocialPollSchema = z.object({
  optionId: z.string().min(1),
});
export type VoteSocialPollInput = z.infer<typeof VoteSocialPollSchema>;

export const SocialEventRsvpStatusSchema = z.enum(['GOING', 'INTERESTED', 'NOT_GOING']);
export type SocialEventRsvpStatus = z.infer<typeof SocialEventRsvpStatusSchema>;

export const CreateSocialEventSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  location: z.string().trim().max(240).optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable().optional(),
  departmentId: z.string().min(1).nullable().optional(),
  groupId: z.string().min(1).nullable().optional(),
});
export type CreateSocialEventInput = z.infer<typeof CreateSocialEventSchema>;

export const RsvpSocialEventSchema = z.object({
  status: SocialEventRsvpStatusSchema,
});
export type RsvpSocialEventInput = z.infer<typeof RsvpSocialEventSchema>;
