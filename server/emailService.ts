import nodemailer from 'nodemailer';
import type { OtpPurpose } from './otpSecurity.ts';

export type EmailProviderName = 'resend' | 'brevo' | 'sendgrid' | 'smtp' | 'none';

export interface EmailSendResult {
  sent: boolean;
  provider: EmailProviderName;
  deliveryMode: 'email' | 'dev_console';
  error?: string;
}

interface EmailConfig {
  provider: EmailProviderName;
  fromEmail: string;
  fromName: string;
}

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function detectEmailConfig(): EmailConfig {
  const fromEmail = (
    process.env.EMAIL_FROM ||
    process.env.SMTP_FROM ||
    process.env.SMTP_USER ||
    'noreply@misu.health'
  ).trim();
  const fromName = (process.env.EMAIL_FROM_NAME || 'Misu Healthcare').trim();

  if (process.env.RESEND_API_KEY?.trim()) {
    return { provider: 'resend', fromEmail, fromName };
  }
  if (process.env.BREVO_API_KEY?.trim()) {
    return { provider: 'brevo', fromEmail, fromName };
  }
  if (process.env.SENDGRID_API_KEY?.trim()) {
    return { provider: 'sendgrid', fromEmail, fromName };
  }
  if (process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()) {
    return { provider: 'smtp', fromEmail, fromName };
  }
  return { provider: 'none', fromEmail, fromName };
}

export function buildOtpEmailTemplate(params: {
  otp: string;
  purpose: OtpPurpose;
  expiresMinutes?: number;
}): { subject: string; html: string; text: string } {
  const expiresMinutes = params.expiresMinutes ?? 5;
  const purposeDescriptions: Record<OtpPurpose, { subject: string; heading: string; intro: string }> = {
    register: {
      subject: 'Your Misu verification code (expires in 5 minutes)',
      heading: 'Verify your email for Misu',
      intro: 'Use the 6-digit verification code below to verify your email address and create your Misu account.',
    },
    login: {
      subject: 'Your Misu sign-in code (expires in 5 minutes)',
      heading: 'Sign in to Misu',
      intro: 'Use the 6-digit verification code below to sign in securely without a password.',
    },
    forgot_password: {
      subject: 'Reset your Misu password (code expires in 5 minutes)',
      heading: 'Password reset verification',
      intro: 'Use the 6-digit verification code below to verify your identity and reset your Misu password.',
    },
    super_admin_2fa: {
      subject: 'Misu Super Admin 2FA code (expires in 5 minutes)',
      heading: 'Super Admin 2FA Verification',
      intro: 'Enter this 6-digit 2FA verification code to access the Misu Super Admin console.',
    },
  };

  const copy = purposeDescriptions[params.purpose];
  const safeOtp = escapeHtml(params.otp);

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
            <tr>
              <td style="background:linear-gradient(135deg,#0f766e,#0284c7);padding:24px 28px;color:#ffffff;">
                <div style="font-size:22px;font-weight:800;letter-spacing:-0.02em;">Misu Healthcare</div>
                <div style="font-size:12px;opacity:0.9;margin-top:4px;">Verified Doctors · Numbered Slots · Direct Care</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <h1 style="margin:0 0 10px;font-size:20px;font-weight:700;color:#0f172a;">${escapeHtml(copy.heading)}</h1>
                <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#475569;">${escapeHtml(copy.intro)}</p>
                <div style="background:#f0fdfa;border:2px dashed #14b8a6;border-radius:16px;padding:20px;text-align:center;margin:0 0 20px;">
                  <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#0f766e;margin-bottom:8px;">One-Time Verification Code</div>
                  <div style="font-family:'Courier New',Courier,monospace;font-size:36px;font-weight:800;letter-spacing:10px;color:#0f172a;line-height:1.2;">${safeOtp}</div>
                </div>
                <p style="margin:0 0 14px;font-size:13px;font-weight:600;color:#0f172a;">
                  Expires in ${expiresMinutes} minutes · Single use · Max 5 wrong attempts.
                </p>
                <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;border-top:1px solid #e2e8f0;padding-top:16px;">
                  If you didn't request this, ignore this email. Never share your verification code with anyone.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `${copy.heading}

${copy.intro}

Your Misu OTP: ${params.otp}

Expires in ${expiresMinutes} minutes. Single use only.

If you didn't request this, ignore this email.`;

  return { subject: copy.subject, html, text };
}

export function buildPasswordChangedEmailTemplate(params: {
  fullName: string;
  changedAtIso: string;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(params.fullName || 'Misu User');
  const formattedDate = new Date(params.changedAtIso).toUTCString();

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;">
            <tr>
              <td style="background:linear-gradient(135deg,#0f766e,#0284c7);padding:24px 28px;color:#ffffff;">
                <div style="font-size:22px;font-weight:800;">Misu Healthcare</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">Your password was changed</h1>
                <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#475569;">
                  Hi ${safeName}, the password for your Misu account was successfully updated on <strong>${escapeHtml(formattedDate)}</strong>.
                </p>
                <p style="margin:0 0 18px;font-size:13px;line-height:1.6;color:#0f766e;background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:12px 14px;">
                  For your protection, all other active sessions have been signed out automatically.
                </p>
                <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;border-top:1px solid #e2e8f0;padding-top:16px;">
                  If you didn't make this change, reset your password immediately or contact Misu support.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `Your password was changed

Hi ${params.fullName || 'Misu User'},

The password for your Misu account was changed on ${formattedDate}.
All other active sessions have been signed out automatically.

If you didn't make this change, reset your password immediately.`;

  return { subject: 'Your Misu password was changed', html, text };
}

async function sendViaResend(
  to: string,
  fromEmail: string,
  fromName: string,
  subject: string,
  html: string,
  text: string
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY!.trim();
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `${fromName} <${fromEmail}>`,
      to: [to],
      subject,
      html,
      text,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Resend rejected email (${res.status}): ${errText || 'Check RESEND_API_KEY and verified EMAIL_FROM domain.'}`);
  }
}

async function sendViaBrevo(
  to: string,
  fromEmail: string,
  fromName: string,
  subject: string,
  html: string,
  text: string
): Promise<void> {
  const apiKey = process.env.BREVO_API_KEY!.trim();
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender: { name: fromName, email: fromEmail },
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Brevo rejected email (${res.status}): ${errText || 'Check BREVO_API_KEY and verified sender email.'}`);
  }
}

async function sendViaSendGrid(
  to: string,
  fromEmail: string,
  fromName: string,
  subject: string,
  html: string,
  text: string
): Promise<void> {
  const apiKey = process.env.SENDGRID_API_KEY!.trim();
  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: fromEmail, name: fromName },
      subject,
      content: [
        { type: 'text/plain', value: text },
        { type: 'text/html', value: html },
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`SendGrid rejected email (${res.status}): ${errText || 'Check SENDGRID_API_KEY and Single Sender Verification.'}`);
  }
}

async function sendViaSmtp(
  to: string,
  fromEmail: string,
  fromName: string,
  subject: string,
  html: string,
  text: string
): Promise<void> {
  const host = process.env.SMTP_HOST!.trim();
  const port = Number(process.env.SMTP_PORT || '587');
  const user = process.env.SMTP_USER!.trim();
  const rawPass = process.env.SMTP_PASS!;
  // Google displays 16-char App Passwords in 4 groups separated by spaces; strip spaces if it matches that format
  const pass =
    host.toLowerCase().includes('gmail') && /^[a-zA-Z]{4}(\s+[a-zA-Z]{4}){3}$/.test(rawPass.trim())
      ? rawPass.replace(/\s+/g, '')
      : rawPass.trim();

  const transporter = nodemailer.createTransport({
    host,
    port: Number.isFinite(port) && port > 0 ? port : 587,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  await transporter.sendMail({
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject,
    text,
    html,
  });
}

function formatFriendlyMailError(provider: EmailProviderName, rawMsg: string): string {
  if (rawMsg.includes('535-5.7.8') || rawMsg.includes('Username and Password not accepted')) {
    return 'Email provider login rejected (Gmail 535-5.7.8). Use a 16-character Google App Password (with 2-Step Verification enabled) in SMTP_PASS, verify SMTP_USER is your full Gmail address, or configure Resend/Brevo/SendGrid.';
  }
  if (rawMsg.toLowerCase().includes('sender') || rawMsg.toLowerCase().includes('domain is not verified')) {
    return `Sender address not verified (${provider.toUpperCase()}). Verify EMAIL_FROM / SMTP_FROM in your email provider dashboard. Details: ${rawMsg}`;
  }
  return `Failed to send OTP email via ${provider.toUpperCase()}. ${rawMsg}`;
}

async function dispatchEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ ok: boolean; provider: EmailProviderName; error?: string }> {
  const cfg = detectEmailConfig();
  if (cfg.provider === 'none') {
    return { ok: false, provider: 'none', error: 'No email provider configured.' };
  }

  try {
    if (cfg.provider === 'resend') {
      await sendViaResend(params.to, cfg.fromEmail, cfg.fromName, params.subject, params.html, params.text);
    } else if (cfg.provider === 'brevo') {
      await sendViaBrevo(params.to, cfg.fromEmail, cfg.fromName, params.subject, params.html, params.text);
    } else if (cfg.provider === 'sendgrid') {
      await sendViaSendGrid(params.to, cfg.fromEmail, cfg.fromName, params.subject, params.html, params.text);
    } else if (cfg.provider === 'smtp') {
      await sendViaSmtp(params.to, cfg.fromEmail, cfg.fromName, params.subject, params.html, params.text);
    }
    return { ok: true, provider: cfg.provider };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Email delivery error.';
    return { ok: false, provider: cfg.provider, error: formatFriendlyMailError(cfg.provider, rawMsg) };
  }
}

export async function sendOtpEmail(params: {
  to: string;
  otp: string;
  purpose: OtpPurpose;
  isProd: boolean;
}): Promise<EmailSendResult> {
  const template = buildOtpEmailTemplate({
    otp: params.otp,
    purpose: params.purpose,
    expiresMinutes: 5,
  });

  // Development-only console OTP logging (NEVER log OTPs in production)
  if (!params.isProd) {
    console.log(`[Misu DEV OTP] To: ${params.to} | Purpose: ${params.purpose} | OTP: ${params.otp} (expires in 5m)`);
  }

  const cfg = detectEmailConfig();
  if (cfg.provider === 'none') {
    if (params.isProd || process.env.ALLOW_DEV_OTP_FALLBACK === 'false') {
      return {
        sent: false,
        provider: 'none',
        deliveryMode: 'email',
        error:
          'Email delivery is not configured on the server. Set RESEND_API_KEY, BREVO_API_KEY, SENDGRID_API_KEY, or SMTP_* variables.',
      };
    }
    return {
      sent: true,
      provider: 'none',
      deliveryMode: 'dev_console',
    };
  }

  const result = await dispatchEmail({
    to: params.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
  });

  if (!result.ok) {
    if (!params.isProd) {
      console.error(`[Misu Email Error via ${result.provider}] Failed sending OTP to ${params.to}: ${result.error}`);
    }
    return {
      sent: false,
      provider: result.provider,
      deliveryMode: 'email',
      error: `Failed to send OTP email via ${result.provider.toUpperCase()}. ${result.error || 'Please check sender verification and API credentials.'}`,
    };
  }

  return {
    sent: true,
    provider: result.provider,
    deliveryMode: 'email',
  };
}

export async function sendPasswordChangedEmail(params: {
  to: string;
  fullName: string;
  changedAtIso: string;
  isProd: boolean;
}): Promise<void> {
  const cfg = detectEmailConfig();
  const template = buildPasswordChangedEmailTemplate({
    fullName: params.fullName,
    changedAtIso: params.changedAtIso,
  });

  if (cfg.provider === 'none') {
    if (!params.isProd) {
      console.log(`[Misu DEV Email] Password changed confirmation for ${params.to}`);
    }
    return;
  }

  const result = await dispatchEmail({
    to: params.to,
    subject: template.subject,
    html: template.html,
    text: template.text,
  });
  if (!result.ok && !params.isProd) {
    console.error(`[Misu Email Error] Password changed email failed for ${params.to}: ${result.error}`);
  }
}

export async function sendAppointmentConfirmationEmail(params: {
  to: string;
  patientName: string;
  appointmentId: string;
  doctorName: string;
  providerName: string;
  date: string;
  slotNumber: number;
  estimatedTime: string;
  bookedAtIst: string;
  fee: number;
  paymentId: string;
  isProd: boolean;
}): Promise<void> {
  const subject = `Appointment Confirmed (${params.appointmentId}) — ${params.doctorName}`;
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
      <div style="background:linear-gradient(135deg,#0f766e,#0284c7);padding:20px 24px;color:#ffffff;">
        <div style="font-size:20px;font-weight:800;">Misu Appointment Confirmed</div>
        <div style="font-size:12px;opacity:0.9;margin-top:4px;">ID: ${escapeHtml(params.appointmentId)} · Fees Paid (INR ${params.fee})</div>
      </div>
      <div style="padding:24px;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 12px;">Hi ${escapeHtml(params.patientName)},</p>
        <p style="margin:0 0 16px;">Your appointment with <strong>${escapeHtml(params.doctorName)}</strong> at <strong>${escapeHtml(params.providerName)}</strong> is confirmed.</p>
        <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:14px;margin-bottom:16px;">
          <div><strong>Date:</strong> ${escapeHtml(params.date)}</div>
          <div><strong>Arrival Slot:</strong> Slot #${params.slotNumber} (Est. ${escapeHtml(params.estimatedTime)})</div>
          <div><strong>Booked on:</strong> ${escapeHtml(params.bookedAtIst)}</div>
          <div><strong>Payment ID:</strong> ${escapeHtml(params.paymentId)}</div>
        </div>
        <p style="margin:0;font-size:12px;color:#64748b;">Cancel at least 2 hours before arrival time for an automatic full refund.</p>
      </div>
    </div>
  </body>
</html>`;
  const text = `Appointment Confirmed (${params.appointmentId})\nDoctor: ${params.doctorName}\nHospital: ${params.providerName}\nDate: ${params.date} | Slot #${params.slotNumber} (~${params.estimatedTime})\nBooked on: ${params.bookedAtIst}\nFees Paid: INR ${params.fee} (Payment ID: ${params.paymentId})`;

  const cfg = detectEmailConfig();
  if (cfg.provider === 'none') {
    if (!params.isProd) console.log(`[Misu DEV Email] Confirmation -> ${params.to} | ${params.appointmentId}`);
    return;
  }
  await dispatchEmail({ to: params.to, subject, html, text });
}

export async function sendAppointmentReminderEmail(params: {
  to: string;
  patientName: string;
  appointmentId: string;
  doctorName: string;
  providerName: string;
  date: string;
  slotNumber: number;
  estimatedTime: string;
  hoursBefore: 24 | 2;
  oneTapCancelUrl: string;
  isProd: boolean;
}): Promise<void> {
  const subject = `Reminder (${params.hoursBefore}h left): ${params.doctorName} — Slot #${params.slotNumber}`;
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;padding:24px;">
      <h2 style="margin:0 0 10px;color:#0f766e;">Upcoming Misu Appointment (${params.hoursBefore}h Reminder)</h2>
      <p style="margin:0 0 14px;font-size:14px;">Hi ${escapeHtml(params.patientName)}, your visit with <strong>${escapeHtml(params.doctorName)}</strong> at <strong>${escapeHtml(params.providerName)}</strong> is scheduled for <strong>${escapeHtml(params.date)}</strong> (Slot #${params.slotNumber}, est. ${escapeHtml(params.estimatedTime)}).</p>
      <p style="margin:0 0 18px;font-size:13px;color:#475569;">Can no longer make it? One-tap cancel works up to 2 hours before your slot time for an automatic full refund:</p>
      <a href="${escapeHtml(params.oneTapCancelUrl)}" style="display:inline-block;padding:10px 18px;background:#e11d48;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:13px;">One-Tap Cancel &amp; Full Refund</a>
      <p style="margin:16px 0 0;font-size:11px;color:#64748b;">Note: No refund is available after the 2-hour cutoff before estimated arrival time.</p>
    </div>
  </body>
</html>`;
  const text = `Misu Reminder (${params.hoursBefore}h before): ${params.doctorName} at ${params.providerName} on ${params.date}, Slot #${params.slotNumber} (${params.estimatedTime}).\nOne-tap cancel (valid up to 2 hours before): ${params.oneTapCancelUrl}`;

  const cfg = detectEmailConfig();
  if (cfg.provider === 'none') {
    if (!params.isProd) console.log(`[Misu DEV Reminder ${params.hoursBefore}h] ${params.to} | Cancel link: ${params.oneTapCancelUrl}`);
    return;
  }
  await dispatchEmail({ to: params.to, subject, html, text });
}

export async function sendRefundNotificationEmail(params: {
  to: string;
  patientName: string;
  appointmentId: string;
  amount: number;
  refundId: string;
  status: 'refund_initiated' | 'refunded';
  reason: string;
  isProd: boolean;
}): Promise<void> {
  const subject =
    params.status === 'refunded'
      ? `Refund Processed (INR ${params.amount}) — ${params.appointmentId}`
      : `Full Refund Initiated (INR ${params.amount}) — ${params.appointmentId}`;
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;padding:24px;">
      <h2 style="margin:0 0 10px;color:#0f766e;">${escapeHtml(subject)}</h2>
      <p style="margin:0 0 12px;font-size:14px;">Hi ${escapeHtml(params.patientName)}, your full refund of <strong>INR ${params.amount}</strong> for appointment <strong>${escapeHtml(params.appointmentId)}</strong> (${escapeHtml(params.reason)}) has status: <strong>${params.status === 'refunded' ? 'Refunded' : 'Refund initiated'}</strong>.</p>
      <p style="margin:0 0 8px;font-size:13px;">Refund Reference: <code>${escapeHtml(params.refundId)}</code></p>
      <p style="margin:0;font-size:12px;color:#64748b;">Your bank typically credits refunds within 3–7 business days to the original payment method.</p>
    </div>
  </body>
</html>`;
  const text = `${subject}\nRefund Reference: ${params.refundId}\nReason: ${params.reason}\nBanks may take several days to credit the refund.`;

  const cfg = detectEmailConfig();
  if (cfg.provider === 'none') {
    if (!params.isProd) console.log(`[Misu DEV Refund Email] ${params.to} | ${params.appointmentId} | ${params.refundId}`);
    return;
  }
  await dispatchEmail({ to: params.to, subject, html, text });
}

