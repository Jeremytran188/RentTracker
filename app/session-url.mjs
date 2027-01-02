// Sign-ins and email links come back with the session's tokens after the #.
// Supabase removes them by adding a history entry, which leaves them behind the Back button.
// Passing null lets Next.js update its own copy of the address. With history.state it would put the tokens back.
export function hideTokens() {
  if (new URLSearchParams(location.hash.slice(1)).has("access_token"))
    history.replaceState(null, "", location.pathname + location.search);
}

// For Supabase's detectSessionInUrl, which is called after the address has been read.
export function detectSession(_, params) {
  hideTokens();
  return Boolean(params.access_token || params.error || params.error_description || params.error_code);
}
