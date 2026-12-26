export function mailConfigured(env) {
  const provider = env.GMAIL_USER || env.GMAIL_APP_PASSWORD
    ? /^[^\s@,;<>]+@gmail\.com$/i.test(env.GMAIL_USER) &&
      env.GMAIL_APP_PASSWORD?.replace(/\s/g, "").length === 16
    : env.RESEND_API_KEY && env.REMINDER_FROM;
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SECRET_KEY &&
    provider &&
    URL.canParse(env.RENTTRACKER_URL) && new URL(env.RENTTRACKER_URL).protocol === "https:");
}

export function remindersConfigured(env) {
  return Boolean(env.CRON_SECRET && mailConfigured(env));
}
