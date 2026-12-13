import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError, errorMessage } from '@/services/api/errors';

/** Maps server field errors (e.g. 409 duplicates, 422 validation) onto form fields. */
export function applyServerErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>, fields: readonly string[]): void {
  if (err instanceof ApiError && err.details) {
    let mapped = false;
    for (const [field, messages] of Object.entries(err.details)) {
      if (fields.includes(field) && messages[0]) {
        setError(field as Path<T>, { type: 'server', message: messages[0] }, { shouldFocus: !mapped });
        mapped = true;
      }
    }
    if (mapped) return;
  }
  setError('root' as Path<T>, { type: 'server', message: errorMessage(err) });
}

/** Unique, sorted, non-empty values for datalist suggestions. */
export function distinctValues(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.filter((v): v is string => !!v && v.trim() !== ''))].sort((a, b) => a.localeCompare(b));
}
