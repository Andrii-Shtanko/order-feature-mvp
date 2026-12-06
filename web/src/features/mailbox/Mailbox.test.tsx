import { render, screen } from '@testing-library/react';
import Mailbox from './Mailbox';
import { fetchMailbox } from '../../api';

/**
 * Unit tests for the local mailbox page (REQ-35): lists delivered
 * messages with recipient, body and delivery time; an empty mailbox
 * renders "No messages yet."
 */

jest.mock('../../api');

const mockedFetchMailbox = fetchMailbox as jest.MockedFunction<typeof fetchMailbox>;

beforeEach(() => {
  mockedFetchMailbox.mockReset();
});

describe('Mailbox', () => {
  it('renders "No messages yet." for an empty mailbox (REQ-35)', async () => {
    mockedFetchMailbox.mockResolvedValue({ messages: [] });
    render(<Mailbox />);
    expect(await screen.findByTestId('mailbox-empty')).toHaveTextContent('No messages yet.');
  });

  it('lists delivered messages with recipient and body', async () => {
    mockedFetchMailbox.mockResolvedValue({
      messages: [
        {
          id: 'm1',
          to: 'alice@example.com',
          body: 'Thanks for your order 99999999.',
          deliveredAt: '2026-12-06T12:05:00.000Z',
        },
      ],
    });
    render(<Mailbox />);
    expect(await screen.findByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByText(/Thanks for your order 99999999\./)).toBeInTheDocument();
  });

  it('shows a generic error when the mailbox cannot be loaded', async () => {
    mockedFetchMailbox.mockRejectedValue(new Error('Something went wrong. Please try again.'));
    render(<Mailbox />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.',
    );
  });

  it('scopes the fetch to the session email when one is provided', async () => {
    mockedFetchMailbox.mockResolvedValue({ messages: [] });
    render(<Mailbox sessionEmail="alice@example.com" />);

    // The session email goes to the API as the recipient filter — a viewer
    // sees only their own mail, not the whole demo inbox.
    await screen.findByTestId('mailbox-empty');
    expect(mockedFetchMailbox).toHaveBeenCalledWith('alice@example.com');
  });

  it('fetches the full mailbox when no session email is provided', async () => {
    mockedFetchMailbox.mockResolvedValue({ messages: [] });
    render(<Mailbox />);

    await screen.findByTestId('mailbox-empty');
    expect(mockedFetchMailbox).toHaveBeenCalledWith(undefined);
  });
});
