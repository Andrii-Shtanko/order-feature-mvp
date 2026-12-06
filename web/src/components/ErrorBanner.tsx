/**
 * Shared alert banner (C.20): the exact JSX the three duplicated error
 * blocks rendered — role="alert" and the expired-status danger styling.
 */
export default function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-md border border-status-expired bg-status-expired/10 mb-6 px-4 py-3 text-sm text-status-expired"
    >
      {message}
    </div>
  );
}
