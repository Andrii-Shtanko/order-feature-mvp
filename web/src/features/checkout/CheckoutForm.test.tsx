import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CheckoutForm from './CheckoutForm';
import { fetchCheckoutContext } from '../../api';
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
];

const baseProps = {
  products,
  quantities: { '11111111-1111-1111-1111-111111111111': 2 },
  defaultCountry: 'GB' as Country,
  defaultCurrency: 'GBP' as Currency,
  onSubmit: jest.fn<Promise<void>, [CheckoutRequestDto]>(),
};

describe('CheckoutForm prefill-dirty (B.16)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not overwrite a manually chosen country when prefill resolves (B.16)', async () => {
    mockedFetchCheckoutContext.mockResolvedValue({ country: 'IE', currency: 'EUR' });
    render(<CheckoutForm {...baseProps} />);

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
    render(<CheckoutForm {...baseProps} />);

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
    render(<CheckoutForm {...baseProps} />);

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

  async function actAdvance(ms: number): Promise<void> {
    await waitFor(() => {
      jest.advanceTimersByTime(ms);
    });
  }
});
