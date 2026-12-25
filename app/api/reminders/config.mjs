export function remindersConfigured(env) {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SECRET_KEY &&
    env.CRON_SECRET && env.RESEND_API_KEY && env.REMINDER_FROM &&
    URL.canParse(env.RENTTRACKER_URL) && new URL(env.RENTTRACKER_URL).protocol === "https:");
}
