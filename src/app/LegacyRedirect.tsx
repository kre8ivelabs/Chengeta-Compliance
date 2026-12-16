import { Navigate, useLocation, useParams } from 'react-router';
import { ROUTES } from '@/constants/routes';

/** /product moved to /platform. */
export function ProductRedirect() {
  return <Navigate to={ROUTES.product} replace />;
}

/** /verify-email is the address in the brief; the page lives at /register/verify. The token query string is kept. */
export function VerifyEmailRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={`${ROUTES.registerVerify}${search}${hash}`} replace />;
}

/** Control Centre sections from before it moved (/platform/staff) go to /control-centre/staff, which checks staff access. */
export function LegacyControlCentreRedirect() {
  const { section = '' } = useParams();
  const { search } = useLocation();
  return <Navigate to={`${ROUTES.platform}/${encodeURIComponent(section)}${search}`} replace />;
}
