import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMailboxNotifications } from './useMailboxNotifications';
import { fetchMailbox } from '../api';

/**
 * Unit tests for the new-mail toast hook: polls the scoped mailbox and
 * surfaces a dismissible toast when a message newer than the last seen
 * one arrives. No toast for the first load (those are old mail).
 */

jest.mock('../api');

const mockedFetchMailbox = fetchMailbox as jest.MockedFunction<typeof fetchMailbox>;

const message = (id: string) => ({
  id,
  to: 'alice@example.com',
  body: 'Order 99999999 update.',
  deliveredAt: '2026-12-06T12:05:00.000Z',
});

function Harness({ sessionEmail, onOpen }: { sessionEmail?: string; onOpen?: () => void }) {
  const { toast, dismissToast, openMailbox } = useMailboxNotifications(sessionEmail);
  return (
    <div>
      {toast && (
        <div role="status" data-testid="mail-toast">
          <button type="button" onClick={() => { onOpen?.(); openMailbox(); }}>
            {toast}
          </button>
          <button type="button" onClick={dismissToast}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

describe('useMailboxNotifications', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockedFetchMailbox.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not toast for the messages seen on the first load', async () => {
    mockedFetchMailbox.mockResolvedValue({ messages: [message('m1')] });
    render(<Harness sessionEmail="alice@example.com" />);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByTestId('mail-toast')).not.toBeInTheDocument();
  });

  it('toasts when a new message id appears after the first load', async () => {
    mockedFetchMailbox.mockResolvedValue({ messages: [message('m1')] });
    render(<Harness sessionEmail="alice@example.com" />);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    // Server order is oldest first — the fresh message arrives LAST.
    mockedFetchMailbox.mockResolvedValue({ messages: [message('m1'), message('m2')] });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });

    expect(screen.getByTestId('mail-toast')).toHaveTextContent(/new notification/i);
  });

  it('dismisses the toast and does not re-toast for the same message', async () => {
    mockedFetchMailbox.mockResolvedValue({ messages: [message('m1')] });
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    render(<Harness sessionEmail="alice@example.com" />);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    mockedFetchMailbox.mockResolvedValue({ messages: [message('m1'), message('m2')] });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('mail-toast')).not.toBeInTheDocument();

    // Same top message on the next poll — no re-toast.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.queryByTestId('mail-toast')).not.toBeInTheDocument();
  });

  it('clicking the toast dismisses it and calls the open-mailbox callback', async () => {
    mockedFetchMailbox.mockResolvedValue({ messages: [message('m1')] });
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onOpen = jest.fn();
    render(<Harness sessionEmail="alice@example.com" onOpen={onOpen} />);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    mockedFetchMailbox.mockResolvedValue({ messages: [message('m1'), message('m2')] });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });

    await user.click(screen.getByRole('button', { name: /new notification/i }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('mail-toast')).not.toBeInTheDocument();
  });

  it('does not poll when there is no session email', async () => {
    render(<Harness />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockedFetchMailbox).not.toHaveBeenCalled();
  });

  it('stops polling after unmount', async () => {
    mockedFetchMailbox.mockResolvedValue({ messages: [] });
    const { unmount } = render(<Harness sessionEmail="alice@example.com" />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    const calls = mockedFetchMailbox.mock.calls.length;
    unmount();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(mockedFetchMailbox.mock.calls.length).toBe(calls);
  });

  it('keeps polling after a failed request (temporary failure just delays)', async () => {
    mockedFetchMailbox.mockRejectedValueOnce(new Error('down'));
    render(<Harness sessionEmail="alice@example.com" />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    mockedFetchMailbox.mockResolvedValue({ messages: [message('m1')] });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    await waitFor(() => {
      expect(mockedFetchMailbox.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });
});
