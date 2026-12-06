/**
 * Fetch JSON with automatic retries for slow/unstable connections and 5xx/timeout responses.
 */
export async function fetchJsonWithRetry<T = any>(
  url: string,
  options?: RequestInit,
  retries = 2,
  baseDelayMs = 800
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, options);

      // Retry on transient server/gateway errors (500, 502, 503, 504)
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1)));
        continue;
      }

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(`Server returned ${res.status} (${res.statusText || 'non-JSON response'})`);
      }

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `Request failed with status ${res.status}`);
      }
      return json as T;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1)));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Network request failed');
}
