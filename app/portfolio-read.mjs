export async function readPortfolio(cloud, owner, signal) {
  const result = await cloud.from("portfolios")
    .select("data,revision").eq("owner", owner)
    .abortSignal(signal).maybeSingle().retry(false);
  // Only switch paths on a transport failure. Respect HTTP responses, including denials.
  if (result.status !== 0 || signal.aborted) return result;
  try {
    const { data: { session } } = await cloud.auth.getSession();
    if (!session || signal.aborted) return result;
    const response = await fetch("/api/portfolio?owner=" + encodeURIComponent(owner), {
      headers: { Authorization: "Bearer " + session.access_token },
      cache: "no-store", redirect: "error", signal,
    });
    if (!response.ok) return { ...result, status: response.status };
    return { data: await response.json(), error: null, status: response.status };
  } catch {
    return result;
  }
}
