import type { AuthUser } from '@/types/auth';
import { ROUTES } from '@/constants/routes';

/** Where an account lands after sign-in. The server decides the workspace; this only picks the screen. */
export function homeFor(user: Pick<AuthUser, 'workspace'> | null | undefined): string {
  return user?.workspace === 'platform' ? ROUTES.platform : ROUTES.dashboard;
}

/** Keeps a "return to" path only when it belongs to the account's own workspace. */
export function destinationFor(user: Pick<AuthUser, 'workspace'>, from: string | undefined): string {
  if (!from || from === '/' || from === ROUTES.login) return homeFor(user);
  const isPlatformPath = from === ROUTES.platform || from.startsWith(`${ROUTES.platform}/`) || from.startsWith(`${ROUTES.platform}?`);
  if (user.workspace === 'platform') return isPlatformPath ? from : homeFor(user);
  return isPlatformPath ? homeFor(user) : from;
}
