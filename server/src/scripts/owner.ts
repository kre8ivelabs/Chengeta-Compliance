import { parseArgs } from 'node:util';
import { userInfo } from 'node:os';
import { createDb } from '../db.ts';
import { loadEnv } from '../env.ts';
import { bootstrapOwner, OWNER_LINK_HOURS, OwnerCommandError, recoverOwner } from '../auth/owner.ts';

/**
 * Controlled deployment command for the CHENGETA owner account. Run on the
 * server, with the server's environment:
 *
 *   npm run owner:bootstrap -- --email owner@example.com --first-name Ada --last-name Moyo --operator "Your Name" --yes
 *   npm run owner:recover   -- --email owner@example.com --reason "Lost authenticator phone" --operator "Your Name" --yes
 *
 * It prints a one-time set-password link once. Hand it to the owner over a
 * trusted channel; it expires after 24 hours. There is no web endpoint that
 * does this.
 */
const [command, ...rest] = process.argv.slice(2);
const { values } = parseArgs({
  args: rest,
  options: {
    email: { type: 'string' },
    'first-name': { type: 'string' },
    'last-name': { type: 'string' },
    operator: { type: 'string' },
    reason: { type: 'string' },
    yes: { type: 'boolean', default: false },
  },
  strict: true,
});

async function main() {
  if (command !== 'bootstrap' && command !== 'recover') throw new OwnerCommandError('Usage: owner.ts bootstrap|recover --email ... --operator ... --yes');
  if (!values.yes) throw new OwnerCommandError('Add --yes to confirm. This changes the owner account and is recorded in the audit trail.');
  const env = loadEnv();
  const db = createDb(env.DATABASE_URL);
  const operator = `${values.operator ?? ''}`.trim() ? `${values.operator} (os user ${userInfo().username})` : '';
  try {
    const out = command === 'bootstrap'
      ? await bootstrapOwner(db, env, { email: values.email ?? '', firstName: values['first-name'] ?? '', lastName: values['last-name'] ?? '', operator })
      : await recoverOwner(db, env, { email: values.email ?? '', reason: values.reason ?? '', operator });
    process.stdout.write(
      [
        `${command === 'bootstrap' ? 'Owner account provisioned' : 'Owner recovery complete'} for ${values.email}.`,
        `One-time set-password link (valid ${OWNER_LINK_HOURS} hours, shown only now):`,
        `  ${out.setPasswordUrl}`,
        'Give it to the owner over a trusted channel. At first sign-in they must enrol an authenticator app.',
        'This action is recorded in the platform audit trail and the security trail.',
        '',
      ].join('\n'),
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`${e instanceof OwnerCommandError ? e.message : e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
