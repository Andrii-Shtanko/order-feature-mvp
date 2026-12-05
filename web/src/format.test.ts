import { formatMoney } from './format';

describe('formatMoney', () => {
  it('formats GBP with a symbol and 2 dp', () => {
    expect(formatMoney(191.98, 'GBP')).toBe('£191.98');
  });

  it('formats EUR with a symbol and 2 dp', () => {
    expect(formatMoney(227.55, 'EUR')).toBe('€227.55');
  });

  it('pads to two decimals', () => {
    expect(formatMoney(32, 'GBP')).toBe('£32.00');
  });
});
