import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeResponse } from '@qsystem/contracts';

const mockListStories = vi.fn();
const mockCreateStory = vi.fn();
const mockMarkStoryViewed = vi.fn();
const mockDeleteStory = vi.fn();
const mockVotePoll = vi.fn();
const mockListEvents = vi.fn();
const mockCreateEvent = vi.fn();
const mockRsvpEvent = vi.fn();
const mockDeleteEvent = vi.fn();
const mockListBirthdays = vi.fn();

vi.mock('../src/lib/adapters/social.adapter', () => ({
  listSocialStories: (...args: unknown[]) => mockListStories(...args),
  createSocialStory: (...args: unknown[]) => mockCreateStory(...args),
  markSocialStoryViewed: (...args: unknown[]) => mockMarkStoryViewed(...args),
  deleteSocialStory: (...args: unknown[]) => mockDeleteStory(...args),
  uploadSocialMediaFile: vi.fn(),
  voteSocialPoll: (...args: unknown[]) => mockVotePoll(...args),
  listSocialEvents: (...args: unknown[]) => mockListEvents(...args),
  createSocialEvent: (...args: unknown[]) => mockCreateEvent(...args),
  rsvpSocialEvent: (...args: unknown[]) => mockRsvpEvent(...args),
  deleteSocialEvent: (...args: unknown[]) => mockDeleteEvent(...args),
  listSocialBirthdays: (...args: unknown[]) => mockListBirthdays(...args),
}));

vi.mock('../src/components/qsocial/MessengerDock', () => ({
  useMessenger: () => ({ openDirectWithUser: vi.fn() }),
}));

import { BirthdayWidget } from '../src/components/qsocial/BirthdayWidget';
import { EventsPanel } from '../src/components/qsocial/EventsPanel';
import { PollCard } from '../src/components/qsocial/PollCard';
import { StoriesBar } from '../src/components/qsocial/StoriesBar';

const ME: MeResponse = {
  id: 'u-me',
  email: 'me@qsystem.vn',
  name: 'Nguyễn Minh Quân',
  role: 'MANAGER',
  departmentId: 'd1',
  managedDepartmentIds: ['d1'],
};

describe('QSocial Phase 6 — StoriesBar, PollCard, EventsPanel & BirthdayWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListStories.mockResolvedValue([
      {
        id: 'st-1',
        authorId: 'u-ha',
        authorName: 'Trần Thu Hà',
        authorAvatarUrl: null,
        caption: 'Chào buổi sáng cả đội',
        background: 'purple',
        media: null,
        viewedByMe: false,
        viewCount: 2,
        viewers: [],
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
        createdAt: new Date().toISOString(),
      },
    ]);
    mockMarkStoryViewed.mockResolvedValue({ viewed: true, viewCount: 3 });
    mockVotePoll.mockResolvedValue({
      id: 'poll-1',
      postId: 'post-1',
      question: 'Chọn địa điểm liên hoan',
      allowMultiple: false,
      endsAt: null,
      totalVotes: 2,
      myOptionIds: ['opt-1'],
      options: [
        { id: 'opt-1', label: 'Đà Nẵng', voteCount: 2, votedByMe: true },
        { id: 'opt-2', label: 'Đà Lạt', voteCount: 0, votedByMe: false },
      ],
    });
    mockListEvents.mockResolvedValue([
      {
        id: 'ev-1',
        organizerId: 'u-me',
        organizerName: 'Nguyễn Minh Quân',
        title: 'Họp tổng kết Quý 4',
        description: 'Chia sẻ kết quả và kế hoạch năm mới',
        location: 'Hội trường tầng 5',
        coverUrl: null,
        departmentId: null,
        departmentName: null,
        groupId: null,
        groupName: null,
        startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        endsAt: null,
        goingCount: 5,
        interestedCount: 2,
        myRsvp: 'GOING',
        attendees: [],
        createdAt: '2026-11-27T08:00:00.000Z',
      },
    ]);
    mockRsvpEvent.mockResolvedValue({
      id: 'ev-1',
      organizerId: 'u-me',
      organizerName: 'Nguyễn Minh Quân',
      title: 'Họp tổng kết Quý 4',
      description: 'Chia sẻ kết quả và kế hoạch năm mới',
      location: 'Hội trường tầng 5',
      coverUrl: null,
      departmentId: null,
      departmentName: null,
      groupId: null,
      groupName: null,
      startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      endsAt: null,
      goingCount: 4,
      interestedCount: 3,
      myRsvp: 'INTERESTED',
      attendees: [],
      createdAt: '2026-11-27T08:00:00.000Z',
    });
    mockListBirthdays.mockResolvedValue([
      {
        userId: 'u-ha',
        name: 'Trần Thu Hà',
        avatarUrl: null,
        departmentName: 'Kỹ thuật',
        birthMonth: 11,
        birthDay: 27,
        daysUntil: 0,
        isToday: true,
      },
    ]);
  });

  afterEach(() => {
    cleanup();
  });

  it('renders Facebook-style StoriesBar carousel with Tạo tin card and active 24h story', async () => {
    const { container } = render(<StoriesBar me={ME} />);
    expect(screen.getByRole('region', { name: 'Tin 24 giờ' })).toHaveAttribute(
      'aria-roledescription',
      'carousel',
    );
    expect(screen.getByText('Tạo tin')).toBeInTheDocument();
    expect(await screen.findByText('Trần Thu Hà')).toBeInTheDocument();
    expect(container.querySelector('.qsocial-stories-track')).not.toBeNull();
  });

  it('renders PollCard with semantic <progress> elements and handles vote click', async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    render(
      <PollCard
        poll={{
          id: 'poll-1',
          postId: 'post-1',
          question: 'Chọn địa điểm liên hoan',
          allowMultiple: false,
          endsAt: null,
          totalVotes: 1,
          myOptionIds: [],
          options: [
            { id: 'opt-1', label: 'Đà Nẵng', voteCount: 1, votedByMe: false },
            { id: 'opt-2', label: 'Đà Lạt', voteCount: 0, votedByMe: false },
          ],
        }}
        onUpdated={onUpdated}
      />,
    );

    const bars = screen.getAllByRole('progressbar');
    expect(bars).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: /Đà Nẵng/i }));
    await waitFor(() => {
      expect(mockVotePoll).toHaveBeenCalledWith('poll-1', 'opt-1');
      expect(onUpdated).toHaveBeenCalled();
    });
  });

  it('renders EventsPanel RSVP controls and BirthdayWidget colleague birthday today', async () => {
    const user = userEvent.setup();
    render(
      <>
        <EventsPanel me={ME} />
        <BirthdayWidget meId={ME.id} />
      </>,
    );

    expect(await screen.findByText('Họp tổng kết Quý 4')).toBeInTheDocument();
    expect(await screen.findByText('Sinh nhật hôm nay')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Quan tâm' }));
    await waitFor(() => {
      expect(mockRsvpEvent).toHaveBeenCalledWith('ev-1', 'INTERESTED');
    });
  });
});
