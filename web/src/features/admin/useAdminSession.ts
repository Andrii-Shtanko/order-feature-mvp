import { useCallback, useState } from 'react';
import { AuthError } from '../../api';

/**
 * Admin session state (C.20): holds the in-memory bearer token and the
 * shared fallback behavior for the four admin handlers — any AuthError
 * clears the token so the caller returns to the login phase (INV-5: every
 * /admin/* call may be rejected with 401). The error message itself is
 * reported through `onOtherError` so App keeps one admin error banner.
 */
export function useAdminSession(): {
  adminToken: string | null;
  setAdminToken: (token: string | null) => void;
  /** Wraps a handler's error: AuthError resets the token, others report. */
  handleAdminError: (err: unknown, onOtherError: (err: unknown) => void) => boolean;
} {
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const handleAdminError = useCallback(
    (err: unknown, onOtherError: (err: unknown) => void): boolean => {
      if (err instanceof AuthError) {
        // INV-5: back to login — token invalid or expired.
        setAdminToken(null);
        return true;
      }
      onOtherError(err);
      return false;
    },
    [],
  );

  return { adminToken, setAdminToken, handleAdminError };
}
