/**
 * E-Mail-Versand (z. B. für Einladungen und „Passwort vergessen“).
 *
 * Eingerichtet über Umgebungsvariablen:
 *   SMTP_HOST, SMTP_PORT (465 = SSL/TLS, sonst STARTTLS), SMTP_BENUTZER, SMTP_PASSWORT,
 *   SMTP_ABSENDER („Firma <office@firma.at>“, sonst der Benutzername)
 */
import nodemailer from 'nodemailer';

export interface Mailer {
  senden(an: string, betreff: string, text: string): Promise<void>;
}

export function mailerAusUmgebung(env: NodeJS.ProcessEnv = process.env): Mailer | undefined {
  const host = env.SMTP_HOST?.trim();
  if (!host) return undefined;
  const port = Number(env.SMTP_PORT ?? 465) || 465;
  const user = env.SMTP_BENUTZER?.trim();
  const transport = nodemailer.createTransport({
    host, port, secure: port === 465,
    auth: user && env.SMTP_PASSWORT ? { user, pass: env.SMTP_PASSWORT } : undefined,
  });
  const from = env.SMTP_ABSENDER?.trim() || user || `ausschreibung@${host}`;
  return {
    async senden(an, betreff, text) {
      await transport.sendMail({ from, to: an, subject: betreff, text });
    },
  };
}
