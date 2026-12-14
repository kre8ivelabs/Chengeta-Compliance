import { useAlertSummary } from './useOperationsQueries';

/** Counts shown against sidebar items: critical alerts from the alert centre. */
export function useNavBadges(): Record<string, number> {
  const { data } = useAlertSummary();
  if (!data) return {};
  return { renewals: data.critical };
}
