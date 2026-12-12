// Email through the Resend HTTP API. Without RESEND_API_KEY / EMAIL_FROM it logs and skips.
import type { Env } from './lib';

export async function sendEmail(env: Env, to: string, subject: string, html: string, text: string): Promise<boolean> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    console.log('email skipped: RESEND_API_KEY or EMAIL_FROM not set');
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, html, text }),
    });
    if (!res.ok) console.error('resend failed', res.status);
    return res.ok;
  } catch (e) {
    console.error('resend error', e);
    return false;
  }
}
