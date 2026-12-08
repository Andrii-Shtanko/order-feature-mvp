import { render, screen } from '@testing-library/react';
import StatusPill from './StatusPill';

/**
 * Unit tests for the shared status pill (C.21): the label always renders
 * (DESIGN.md), known statuses get their STATUS_COLORS class and an unknown
 * status falls back to the neutral surface styling.
 */

describe('StatusPill (C.21)', () => {
  it('renders the label text', () => {
    render(<StatusPill label="paid" status="paid" />);
    expect(screen.getByText('paid')).toBeInTheDocument();
  });

  it('uses the STATUS_COLORS class for a known status', () => {
    render(<StatusPill label="paid" status="paid" />);
    expect(screen.getByText('paid')).toHaveClass('bg-status-paid/10', 'text-status-paid');
  });

  it('uses the existing expired styling for an expired payment status', () => {
    render(<StatusPill label="expired" status="expired" />);
    expect(screen.getByText('expired')).toHaveClass('bg-status-expired/10', 'text-status-expired');
  });

  it('rounds through the shared pill markup', () => {
    render(<StatusPill label="pending" status="pending" />);
    expect(screen.getByText('pending')).toHaveClass('rounded-full', 'px-3', 'py-1');
  });

  it('falls back to the neutral surface class for an unknown status', () => {
    render(<StatusPill label="mystery" status="mystery" />);
    expect(screen.getByText('mystery')).toHaveClass('bg-surface-raised', 'text-text-secondary');
  });

  it('keeps label and status independent so a display label can differ', () => {
    render(<StatusPill label="Payment refunded" status="refunded" />);
    expect(screen.getByText('Payment refunded')).toHaveClass('text-status-refunded');
  });
});
