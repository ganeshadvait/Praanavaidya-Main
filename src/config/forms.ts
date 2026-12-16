/**
 * Form endpoints, one entry per hospital. Server-side only: the browser never sees these URLs,
 * it posts to this site's own proxy routes, which forward to them:
 *   /api/google-sheet-lead/ -> appsScriptUrl,  /api/decentcare-lead/ -> decentcareWebhookUrl
 *
 * The real URLs are secrets: set them as environment variables in Vercel
 * (Project → Settings → Environment Variables) and in a local .env file. See .env.example.
 * The values below are only fallbacks / placeholders.
 */

/** Which hospital this site is. */
export const HOSPITAL = 'praanavaidya';

/** Fallback DecentCare webhook, used when DECENTCARE_WEBHOOK_URL_PRAANAVAIDYA is not set. */
const DECENTCARE_PLACEHOLDER =
  'https://api.prod.decentcare.ai/api/v1/webhooks/website-form/06a3e7b4-c823-7bca-8000-2e17ef7570ae/BHuDPMP0sdK_033ZplPLQ35Fozh62NyEzjCwM4FS_vM';

const env = (name: string): string | undefined => {
  const v = (import.meta.env[name] as string | undefined) ?? process.env[name];
  return v && v.trim() ? v.trim() : undefined;
};

export interface HospitalForms {
  name: string;
  /** DecentCare "website-form" webhook (lead tracking). */
  decentcareWebhookUrl: string;
  /** Google Apps Script that sends the enquiry email / sheet row (the existing setup). */
  appsScriptUrl: string;
}

export const hospitals: Record<string, HospitalForms> = {
  praanavaidya: {
    name: 'Praanavaidya Ayurvedic Hospitals',
    decentcareWebhookUrl: env('DECENTCARE_WEBHOOK_URL_PRAANAVAIDYA') ?? DECENTCARE_PLACEHOLDER,
    appsScriptUrl:
      env('APPS_SCRIPT_URL_PRAANAVAIDYA') ??
      'https://script.google.com/macros/s/AKfycbwq7y_yrRp5eQ8yBi6oQqfNJ_utptbw9LymT_JjjjhjPaDBdnmaemGQ7Tuex5kWEuuKfw/exec',
  },
};

export const forms = hospitals[HOSPITAL];
export const usingDecentcarePlaceholder = forms.decentcareWebhookUrl === DECENTCARE_PLACEHOLDER;
