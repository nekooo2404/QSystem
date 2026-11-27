import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeResponse } from '@qsystem/contracts';

const mockListConversations = vi.fn();
const mockListMessages = vi.fn();
const mockSendMessage = vi.fn();
const mockMarkRead = vi.fn();
const mockDeleteMessage = vi.fn();
const mockSetArchived = vi.fn();
const mockClearHistory = vi.fn();
const mockCreateConversation = vi.fn();
const mockAddMembers = vi.fn();

vi.mock('../src/lib/adapters/social-chat.adapter', () => ({
  listChatConversations: (...args: unknown[]) => mockListConversations(...args),
  listChatMessages: (...args: unknown[]) => mockListMessages(...args),
  sendChatMessage: (...args: unknown[]) => mockSendMessage(...args),
  markChatRead: (...args: unknown[]) => mockMarkRead(...args),
  deleteChatMessage: (...args: unknown[]) => mockDeleteMessage(...args),
  setChatArchived: (...args: unknown[]) => mockSetArchived(...args),
  clearChatHistory: (...args: unknown[]) => mockClearHistory(...args),
  createChatConversation: (...args: unknown[]) => mockCreateConversation(...args),
  addChatMembers: (...args: unknown[]) => mockAddMembers(...args),
  connectSocialChatSocket: () => null,
}));

vi.mock('../src/lib/adapters/social.adapter', () => ({
  searchSocialMentions: vi.fn().mockResolvedValue([]),
  uploadSocialMediaFile: vi.fn(),
}));

import { MessengerHeaderPopover, MessengerProvider } from '../src/components/qsocial/MessengerDock';

const ME: MeResponse = {
  id: 'user-me',
  email: 'me@qsystem.vn',
  name: 'Nguyễn Minh Quân',
  role: 'MANAGER',
  departmentId: 'dept-1',
  managedDepartmentIds: ['dept-1'],
};

function makeConv(id: string, displayName: string) {
  return {
    id,
    type: 'DIRECT' as const,
    title: null,
    displayName,
    avatarUrl: null,
    members: [
      {
        userId: 'user-me',
        name: 'Nguyễn Minh Quân',
        role: 'MANAGER' as const,
        avatarUrl: null,
        departmentName: 'Kỹ thuật',
        groupRole: 'ADMIN' as const,
        lastReadAt: null,
      },
      {
        userId: `peer-${id}`,
        name: displayName,
        role: 'EMPLOYEE' as const,
        avatarUrl: null,
        departmentName: 'Kỹ thuật',
        groupRole: 'MEMBER' as const,
        lastReadAt: null,
      },
    ],
    lastMessage: null,
    unreadCount: 0,
    archived: false,
    archivedAt: null,
    clearedBeforeAt: null,
    lastMessageAt: '2026-11-27T08:00:00.000Z',
    createdAt: '2026-11-27T08:00:00.000Z',
  };
}

const CONVS = [
  makeConv('c1', 'Trần Thu Hà'),
  makeConv('c2', 'Hoàng Anh'),
  makeConv('c3', 'Lê Minh Khôi'),
  makeConv('c4', 'Phạm Thảo Vy'),
];

describe('Facebook-style Floating MessengerDock & Chat Heads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockListConversations.mockImplementation(async (opts?: { archived?: boolean }) =>
      opts?.archived ? [] : CONVS,
    );
    mockListMessages.mockImplementation(async (convId: string) => ({
      messages: [
        {
          id: `msg-${convId}`,
          conversationId: convId,
          senderId: 'user-me',
          senderName: 'Nguyễn Minh Quân',
          senderAvatarUrl: null,
          content: `Tin nhắn ${convId}`,
          revoked: false,
          revokedAt: null,
          media: null,
          createdAt: '2026-11-27T08:01:00.000Z',
        },
      ],
      members: CONVS[0].members,
    }));
    mockMarkRead.mockResolvedValue({ lastReadAt: '2026-11-27T08:05:00.000Z' });
    mockSendMessage.mockImplementation(async (convId: string, body: { content: string }) => ({
      id: `sent-${Date.now()}`,
      conversationId: convId,
      senderId: 'user-me',
      senderName: 'Nguyễn Minh Quân',
      senderAvatarUrl: null,
      content: body.content,
      revoked: false,
      revokedAt: null,
      media: null,
      createdAt: '2026-11-27T08:06:00.000Z',
    }));
    mockDeleteMessage.mockResolvedValue({
      id: 'msg-c1',
      mode: 'everyone',
      revokedAt: '2026-11-27T08:07:00.000Z',
    });
    mockSetArchived.mockResolvedValue({ archived: true, archivedAt: '2026-11-27T08:07:00.000Z' });
    mockClearHistory.mockResolvedValue({ clearedBeforeAt: '2026-11-27T08:07:00.000Z' });
  });

  afterEach(() => {
    cleanup();
  });

  it('opens up to 3 floating chat windows side by side, auto-minimizes the 4th to a Chat Head, and enforces IME-safe Enter', async () => {
    const user = userEvent.setup();
    render(
      <MessengerProvider me={ME}>
        <MessengerHeaderPopover />
      </MessengerProvider>,
    );

    // Open TopNav Messenger popover and open 4 conversations sequentially
    for (const name of ['Trần Thu Hà', 'Hoàng Anh', 'Lê Minh Khôi', 'Phạm Thảo Vy']) {
      await user.click(screen.getByRole('button', { name: /Tin nhắn Messenger/i }));
      await user.click(await screen.findByText(name));
    }

    // Only max 3 floating chat windows remain expanded (c2, c3, c4); c1 auto-minimized to a Chat Head bubble
    expect(screen.queryByRole('region', { name: 'Trò chuyện với Trần Thu Hà' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Mở đoạn chat Trần Thu Hà' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Trò chuyện với Hoàng Anh' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Trò chuyện với Lê Minh Khôi' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Trò chuyện với Phạm Thảo Vy' })).toBeInTheDocument();

    // Test IME-safe Enter in Phạm Thảo Vy's floating window
    const input = screen.getByLabelText('Nhập tin nhắn tới Phạm Thảo Vy') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'Chào Vy' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(mockSendMessage).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 });
    await waitFor(() => {
      expect(mockSendMessage).toHaveBeenCalledWith('c4', { content: 'Chào Vy', mediaId: null });
    });
  });

  it('supports minimizing window to Chat Head, restoring it, quick 👍, and unsend for everyone', async () => {
    const user = userEvent.setup();
    render(
      <MessengerProvider me={ME}>
        <MessengerHeaderPopover />
      </MessengerProvider>,
    );

    await user.click(screen.getByRole('button', { name: /Tin nhắn Messenger/i }));
    await user.click(await screen.findByText('Trần Thu Hà'));

    expect(await screen.findByText('Tin nhắn c1')).toBeInTheDocument();

    // Minimize to Chat Head -> window hides, bubble appears -> click bubble restores window
    await user.click(screen.getByRole('button', { name: 'Thu nhỏ đoạn chat Trần Thu Hà' }));
    expect(screen.queryByRole('region', { name: 'Trò chuyện với Trần Thu Hà' })).toBeNull();

    const chatHead = screen.getByRole('button', { name: 'Mở đoạn chat Trần Thu Hà' });
    await user.click(chatHead);
    expect(await screen.findByRole('region', { name: 'Trò chuyện với Trần Thu Hà' })).toBeInTheDocument();

    // Unsend message for everyone via message options
    await user.click(screen.getByRole('button', { name: 'Tùy chọn tin nhắn' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Thu hồi với mọi người' }));
    await waitFor(() => {
      expect(mockDeleteMessage).toHaveBeenCalledWith('msg-c1', 'everyone');
    });
    expect(await screen.findByText('Tin nhắn đã được thu hồi')).toBeInTheDocument();

    // Quick thumbs-up 👍
    await user.click(screen.getByRole('button', { name: 'Gửi lượt thích nhanh' }));
    await waitFor(() => {
      expect(mockSendMessage).toHaveBeenCalledWith('c1', { content: '👍', mediaId: null });
    });
  });
});
