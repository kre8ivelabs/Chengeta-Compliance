import { Navigate, useParams } from 'react-router';
import { ROUTES } from '@/constants/routes';
import { TABS } from './PlatformPage';

/** Readable control-centre paths (/platform/staff, /platform/security …) mapped onto the existing sections. */
const ALIASES: Record<string, string> = {
  organisations: 'organisations',
  customers: 'organisations',
  subscriptions: 'entitlements',
  modules: 'entitlements',
  staff: 'users',
};

export default function PlatformSectionRedirect() {
  const { section = '' } = useParams();
  const tab = ALIASES[section] ?? ((TABS as readonly string[]).includes(section) ? section : null);
  if (!tab) return <Navigate to={ROUTES.platform} replace />;
  return <Navigate to={tab === 'organisations' ? ROUTES.platform : `${ROUTES.platform}?tab=${tab}`} replace />;
}
