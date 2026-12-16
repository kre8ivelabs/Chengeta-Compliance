import type { Db } from './db.ts';
import type { Env } from './env.ts';
import type { FineNotice as NoticeRow, Prisma } from '../generated/client.ts';
import { loadSettings } from './evaluation.ts';
import { channelProviders } from './email.ts';

type Tx = Prisma.TransactionClient;

/** Event notifications for fines. Email, SMS and WhatsApp are logged as not sent until a provider exists. */
export async function notifyFine(tx: Tx, env: Env, orgId: string, notice: NoticeRow, title: string, reason: string) {
  const settings = await loadSettings(tx as unknown as Db, orgId);
  const providers = channelProviders(env);
  const rows: Prisma.NotificationAttemptCreateManyInput[] = (['in_app', 'email', 'sms', 'whatsapp'] as const).map((channel) => {
    const enabled = settings.notifications.channels[channel];
    const status = !enabled ? 'disabled' : channel === 'in_app' ? 'delivered' : providers[channel] ? 'queued' : 'not_sent_provider_not_configured';
    const name = channel === 'email' ? 'email' : channel === 'sms' ? 'SMS' : 'WhatsApp';
    return {
      organisationId: orgId,
      alertId: null,
      subjectType: 'fine',
      subjectId: notice.id,
      alertTitle: title,
      channel,
      recipient: channel === 'in_app' ? 'Organisation alert inbox' : 'Fines contacts',
      recipientId: null,
      status,
      reason: status === 'disabled' ? 'Channel is turned off in organisation settings.' : status === 'delivered' ? `${reason}: shown in the CHENGETA alert inbox.` : status === 'queued' ? `${reason}: queued for the configured ${name} provider.` : `${reason}: not sent because no ${name} provider is configured.`,
    };
  });
  await tx.notificationAttempt.createMany({ data: rows });
}
