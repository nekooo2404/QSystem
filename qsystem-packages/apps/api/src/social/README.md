# QSocial Module

## Responsibility
Internal social network: company/department feed, posts, reactions, comments, saves/hides, profiles, follows, friendships, groups, albums/media, stories, polls/events, and real-time floating chat (Socket.IO + REST).

## Entry Points
- Public API: `src/social/index.ts` (`src/modules/social/index.ts` re-export shim)
- NestJS Module: `src/social/social.module.ts`
- Controllers/Gateways: `social.controller.ts`, `social-chat.controller.ts`, `social-chat.gateway.ts`, `social-extras.controller.ts`

## Public API
- `SocialModule`, `SocialService`, `SocialChatService`, `SocialExtrasService`

## Dependencies
- `iam/`, `storage/`, `common/`, `infrastructure/`, `prisma/`

## Owned Data
- `SocialPost*`, `SocialAlbum`, `SocialProfile`, `SocialFollow`, `SocialFriendship`, `SocialGroup*`, `SocialConversation*`, `SocialMessage`, `SocialStory*`, `SocialEvent*`

## Business Rules
- Post visibility (`COMPANY`, `DEPARTMENT`, `FRIENDS`, `PRIVATE`) is enforced on read and write.
- Soft-deleted posts move to trash with `purgeAt` retention before permanent deletion.

## Security Constraints
- WebSocket chat connections validate JWT and enforce conversation membership via RLS before emitting messages.

## Tests
- `apps/api/test/social.spec.ts`

## Related Modules
- `storage/` (media uploads), `notify/` (mention/comment notifications)
