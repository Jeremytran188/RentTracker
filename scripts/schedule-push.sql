-- Run once after enabling Supabase Cron and pg_net. Set two Vault secrets first:
-- renttracker_push_url = https://YOUR_DOMAIN/api/cron/push
-- renttracker_cron_secret = the deployment's CRON_SECRET
select cron.schedule('renttracker-push', '*/15 * * * *', $job$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'renttracker_push_url'),
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'renttracker_cron_secret')),
    timeout_milliseconds := 55000
  );
$job$);
