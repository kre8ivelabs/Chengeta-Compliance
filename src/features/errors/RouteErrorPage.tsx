import { isRouteErrorResponse, useRouteError } from 'react-router';
import { CircleAlert } from 'lucide-react';

/** Last-resort boundary for render errors and failed lazy chunks. */
export default function RouteErrorPage() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : 'Unknown error';
  return (
    <div className="flex min-h-screen items-center justify-center bg-workspace p-6">
      <div role="alert" className="w-full max-w-md rounded-xl border border-line bg-white p-6 text-center shadow-raised">
        <CircleAlert className="mx-auto h-8 w-8 text-danger" aria-hidden />
        <h1 className="mt-3 text-base font-semibold text-ink">Something went wrong</h1>
        <p className="mt-1 text-xs text-ink-secondary">An unexpected error occurred while displaying this page.</p>
        <pre className="mt-3 overflow-x-auto rounded bg-workspace p-2 text-left text-2xs text-ink-secondary">{message}</pre>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          Reload
        </button>
      </div>
    </div>
  );
}
