const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://localhost:8025";

interface SearchResponse {
  messages: { ID: string }[] | null;
}

interface MessageResponse {
  Text: string;
}

/**
 * Polls Mailpit for the newest email to `to` containing a URL that includes `urlPart`.
 * https://mailpit.axllent.org/docs/api-v1/
 */
export async function waitForEmailLink(to: string, urlPart: string, timeoutMs = 15_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const query = encodeURIComponent(`to:"${to}"`);
    const search = (await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`).then((r) => r.json())) as SearchResponse;

    for (const { ID } of search.messages ?? []) {
      const message = (await fetch(`${MAILPIT_URL}/api/v1/message/${ID}`).then((r) => r.json())) as MessageResponse;
      const url = message.Text.match(/https?:\/\/\S+/g)?.find((u) => u.includes(urlPart));
      if (url) return url;
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`No email to ${to} with a link containing "${urlPart}" within ${timeoutMs}ms`);
}
