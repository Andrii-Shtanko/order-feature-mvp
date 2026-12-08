import { majorUnitsToMinor, minorUnitsToMajor } from './minor-units';

describe('minorUnitsToMajor', () => {
  it('scales integer minor units to a 2 dp major-unit amount', () => {
    expect(minorUnitsToMajor(7999)).toBe(79.99);
    expect(minorUnitsToMajor(9250)).toBe(92.5);
    expect(minorUnitsToMajor(0)).toBe(0);
    expect(minorUnitsToMajor(5)).toBe(0.05);
  });

  it('returns null for a negative value', () => {
    expect(minorUnitsToMajor(-1)).toBeNull();
  });

  it('returns null for a non-integer value', () => {
    expect(minorUnitsToMajor(79.99)).toBeNull();
    expect(minorUnitsToMajor(1.5)).toBeNull();
  });

  it('returns null for a non-number value', () => {
    expect(minorUnitsToMajor('7999')).toBeNull();
    expect(minorUnitsToMajor(null)).toBeNull();
    expect(minorUnitsToMajor(undefined)).toBeNull();
  });
});

describe('majorUnitsToMinor', () => {
  it('rounds a 2 dp major-unit amount to integer minor units', () => {
    expect(majorUnitsToMinor(79.99)).toBe(7999);
    expect(majorUnitsToMinor(92.5)).toBe(9250);
    expect(majorUnitsToMinor(0)).toBe(0);
  });

  it('is the inverse of minorUnitsToMajor for valid inputs', () => {
    for (const minor of [0, 1, 5, 99, 7999, 9250, 24900, 123456]) {
      expect(majorUnitsToMinor(minorUnitsToMajor(minor)!)).toBe(minor);
    }
  });
});
