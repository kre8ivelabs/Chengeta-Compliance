import { z } from 'zod';

const email = z.string().trim().min(1, 'Enter your email address').pipe(z.email('Enter a valid email address'));

/** Password policy for new passwords. The backend enforces the same rules. */
export const newPassword = z
  .string()
  .min(12, 'Use at least 12 characters')
  .regex(/[a-z]/, 'Include a lowercase letter')
  .regex(/[A-Z]/, 'Include an uppercase letter')
  .regex(/[0-9]/, 'Include a number');

export const PASSWORD_RULES: { label: string; test: (v: string) => boolean }[] = [
  { label: '12+ characters', test: (v) => v.length >= 12 },
  { label: 'Lowercase letter', test: (v) => /[a-z]/.test(v) },
  { label: 'Uppercase letter', test: (v) => /[A-Z]/.test(v) },
  { label: 'Number', test: (v) => /[0-9]/.test(v) },
];

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password'),
  rememberMe: z.boolean(),
});
export type LoginFormValues = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email });
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({ password: newPassword, confirmPassword: z.string().min(1, 'Confirm your new password') })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

export const acceptInvitationSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Enter your first name').max(60),
    lastName: z.string().trim().min(1, 'Enter your last name').max(60),
    password: newPassword,
    confirmPassword: z.string().min(1, 'Confirm your password'),
    acceptTerms: z.literal(true, { error: 'You must accept the terms of use to continue' }),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });
export type AcceptInvitationValues = z.input<typeof acceptInvitationSchema>;
