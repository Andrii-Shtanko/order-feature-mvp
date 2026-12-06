import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CheckoutForm from './CheckoutForm';
import { fetchCheckoutContext, resolveCouponCode } from '../../api';
import { CheckoutRequestDto, Country, Currency, ProductDto } from '@order-mvp/shared';

/**
 * Unit tests for the checkout form prefill-dirty rule (B.16): a manual
 * country/currency selection survives the debounced email prefill — the
 * prefill is a default, never a lock, and never overwrites a manual choice.
 * Follows the App.test.tsx pattern: jest.mock('../../api') + RTL.
 */

jest.mock('../../api');

const mockedFetchCheckoutContext = fetchCheckoutContext as jest.MockedFunction<
  typeof fetchCheckoutContext
>;
const mockedResolveCouponCode = resolveCouponCode as jest.MockedFunction<
  typeof resolveCouponCode
>;

const products: ProductDto[] = [
  {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'Oak Dining Chair',
    description: 'Solid oak dining chair.',
    category: 'furniture',
    stock: 12,
    allowSellingWhenOutOfStock: false,
    prices: { GBP: 79.99, EUR: 92.5 },
  },
  {
    id: '33333333-3333-3333-3333-333333333333',
    name: 'Studio Lamp (EUR)',
    description: 'EUR-only product.',
    category: 'electronics',
    stock: 8,
    allowSellingWhenOutOfStock: false,
    prices: { EUR: 60.0 },
  },
];

// State ownership note: country/currency live in App (review I-1) — the
// unit tests drive them through the required props and callbacks, with a
// local dirty ref mirroring what App holds.
const baseProps = () => ({
  products,
  quantities: { '11111111-1111-1111-1111-111111111111': 2 },
  country: 'GB' as Country,
  currency: 'GBP' as Currency,
  selectsDirtyRef: { current: false } as React.MutableRefObject<boolean>,
  onCountryChange: jest.fn(),
  onCurrencyChange: jest.fn(),
  onSubmit: jest.fn<Promise<void>, [CheckoutRequestDto]>(),
});

describe('CheckoutForm prefill-dirty (B.16)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // Lifted-state harness: mirrors what App does — the callback updates the
  // prop, the dirty ref blocks later prefill writes (review I-1 structure).
  function renderWithLiftedState(overrides: Partial<Parameters<typeof CheckoutForm>[0]> = {}) {
    const props = baseProps();
    let current = { country: props.country, currency: props.currency };
    const utils = render(
      <CheckoutForm
        {...props}
        {...overrides}
        country={current.country}
        currency={current.currency}
        onCountryChange={(c) => {
          props.selectsDirtyRef.current = true;
          current = { ...current, country: c };
          rerender();
        }}
        onCurrencyChange={(c) => {
          props.selectsDirtyRef.current = true;
          current = { ...current, currency: c };
          rerender();
        }}
      />,
    );
    function rerender() {
      utils.rerender(
        <CheckoutForm
          {...props}
          {...overrides}
          country={current.country}
          currency={current.currency}
          onCountryChange={(c) => {
            props.selectsDirtyRef.current = true;
            current = { ...current, country: c };
            rerender();
          }}
          onCurrencyChange={(c) => {
            props.selectsDirtyRef.current = true;
            current = { ...current, currency: c };
            rerender();
          }}
        />,
      );
    }
    return { ...utils, props };
  }

  it('does not overwrite a manually chosen country when prefill resolves (B.16)', async () => {
    mockedFetchCheckoutContext.mockResolvedValue({ country: 'IE', currency: 'EUR' });
    renderWithLiftedState();

    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    // Type the email first so the debounce starts, then change the country
    // manually while the debounce window is open.
    await user.type(screen.getByLabelText('Email'), 'brendan@example.com');
    await user.selectOptions(screen.getByLabelText('Delivery country'), 'IE');

    // Cross the 400ms prefill debounce — the context response would set
    // country=IE/currency=EUR, but the manual choice must stand.
    await actAdvance(400);

    await waitFor(() => {
      expect(mockedFetchCheckoutContext).toHaveBeenCalledWith('brendan@example.com');
    });
    expect(screen.getByLabelText('Delivery country')).toHaveValue('IE');
    // Currency was never touched manually, so it stays at its default too —
    // a dirty form skips the whole prefill.
    expect(screen.getByLabelText('Currency')).toHaveValue('GBP');
  });

  it('still prefills both selects when the user has not touched them', async () => {
    mockedFetchCheckoutContext.mockResolvedValue({ country: 'IE', currency: 'EUR' });
    renderWithLiftedState();

    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.type(screen.getByLabelText('Email'), 'brendan@example.com');
    await actAdvance(400);

    await waitFor(() => {
      expect(screen.getByLabelText('Delivery country')).toHaveValue('IE');
      expect(screen.getByLabelText('Currency')).toHaveValue('EUR');
    });
  });

  it('shows unit price and line total per item row', () => {
    jest.useRealTimers();
    render(<CheckoutForm {...baseProps()} />);

    // 2 × £79.99: the row shows the qty-scaled line total on the right and
    // the unit price as secondary text — never a bare unit figure that reads
    // as the line amount, and never one long string that wraps in the
    // narrow sidebar column.
    const row = screen.getByText('Oak Dining Chair × 2').closest('li');
    expect(row).not.toBeNull();
    const lineTotal = within(row!).getByText('£159.98');
    expect(lineTotal).not.toHaveTextContent('each');
    expect(within(row!).getByText('£79.99 each')).toBeInTheDocument();
  });

  it('never renders £0.00 for a product with no price in the selected currency', () => {
    jest.useRealTimers();
    render(
      <CheckoutForm
        {...baseProps()}
        quantities={{ ...baseProps().quantities, '33333333-3333-3333-3333-333333333333': 1 }}
      />,
    );

    // REQ-06: a GBP order cannot contain the EUR-only lamp — the row must
    // say so instead of silently pricing it at zero.
    const row = screen.getByText('Studio Lamp (EUR) × 1').closest('li');
    expect(row).not.toBeNull();
    expect(row).toHaveTextContent('Not available in GBP');
    expect(row).not.toHaveTextContent('£0.00');
  });

  it('uses the session email prefilled and read-only when provided', async () => {
    jest.useRealTimers();
    const onSubmit = jest.fn<Promise<void>, [CheckoutRequestDto]>().mockResolvedValue(undefined);
    mockedFetchCheckoutContext.mockResolvedValue({ country: 'GB', currency: 'GBP' });
    mockedResolveCouponCode.mockResolvedValue({ id: 'coupon-uuid-1' });
    render(
      <CheckoutForm
        {...baseProps()}
        quantities={{ ...baseProps().quantities, '11111111-1111-1111-1111-111111111111': 2 }}
        sessionEmail="alice@example.com"
        onSubmit={onSubmit}
      />,
    );

    const emailInput = screen.getByLabelText('Email');
    expect(emailInput).toHaveValue('alice@example.com');
    expect(emailInput).toHaveAttribute('readonly');

    await userEvent.setup().type(screen.getByLabelText('Coupon (optional)'), 'ALICE10');
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'alice@example.com' }),
      );
    });
  });

  it('keeps the email editable when no session email is provided', () => {
    jest.useRealTimers();
    render(<CheckoutForm {...baseProps()} />);

    expect(screen.getByLabelText('Email')).not.toHaveAttribute('readonly');
  });

  async function actAdvance(ms: number): Promise<void> {
    await waitFor(() => {
      jest.advanceTimersByTime(ms);
    });
  }
});
