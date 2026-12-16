/**
 * Older confirmation links point at /activate. They are handled exactly like
 * /register/verify: confirming the email, and starting the free trial for a
 * newly registered organisation.
 */
export { default } from '@/features/onboarding/VerifyEmailPage';
