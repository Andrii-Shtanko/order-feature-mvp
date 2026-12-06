import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EmailGate from './EmailGate';

describe('EmailGate', () => {
  it('calls onSubmit with the trimmed email on submit', async () => {
    const onSubmit = jest.fn();
    const user = userEvent.setup();
    render(<EmailGate onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('Email'), '  alice@example.com ');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('alice@example.com');
  });

  it('does not call onSubmit for a whitespace-only email', async () => {
    const onSubmit = jest.fn();
    const user = userEvent.setup();
    render(<EmailGate onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('Email'), '   ');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(onSubmit).not.toHaveBeenCalled();
  });
});
