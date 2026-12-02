/**
 * Sends notifications through Expo's push service
 * (https://docs.expo.dev/push-notifications/sending-notifications/), which
 * passes them on to Apple and Google. EXPO_ACCESS_TOKEN is sent when set
 * (only needed if "enhanced push security" is turned on for the project).
 */
export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo takes at most 100 messages per call. */
export const EXPO_BATCH = 100;
const TIMEOUT_MS = 8000;

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** Read by the app when the notification is tapped (`url`: the screen to open). */
  data?: Record<string, string>;
  sound?: 'default';
}

interface Ticket {
  status: 'ok' | 'error';
  details?: { error?: string };
}

/** Send the messages; returns the tokens Expo says no longer reach an installed app. */
export async function sendExpoPush(
  messages: PushMessage[],
  env: NodeJS.ProcessEnv = process.env,
  doFetch: typeof fetch = fetch,
): Promise<string[]> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const key = env.EXPO_ACCESS_TOKEN?.trim();
  if (key) headers.Authorization = `Bearer ${key}`;

  const batches: PushMessage[][] = [];
  for (let i = 0; i < messages.length; i += EXPO_BATCH) batches.push(messages.slice(i, i + EXPO_BATCH));

  const gone: string[] = [];
  await Promise.all(
    batches.map(async (batch) => {
      const res = await doFetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Expo push answered ${res.status}`);
      const { data } = (await res.json()) as { data?: Ticket[] };
      // Tickets come back in the order the messages were sent.
      (data ?? []).forEach((t, i) => {
        if (t.status === 'error' && t.details?.error === 'DeviceNotRegistered') gone.push(batch[i].to);
      });
    }),
  );
  return gone;
}
