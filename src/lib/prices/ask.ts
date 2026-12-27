/** unavailable: no usable answer came back. invalid: one did, but it isn't what we asked for. */
export type Failure = { ok: false; failure: "unavailable" | "invalid"; reason: string };
export type Problem = { commodity: string; month?: string; problem: string };
export const invalid = (reason: string): Failure => ({ ok: false, failure: "invalid", reason });
const unavailable = (reason: string): Failure => ({ ok: false, failure: "unavailable", reason });

type Request = { url: string; accept: string; largest: number };
type Sender = { get?: typeof fetch; pauseMs?: number };

/** The sources usually answer in a second or two, but Eurostat has taken 12. */
const TIME_LIMIT_MS = 15_000;

async function attempt(name: string, { url, accept, largest }: Request, get: typeof fetch): Promise<{ answer: { ok: true; text: string } | Failure; retry: boolean }> {
  try {
    const response = await get(url, { headers: { accept }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIME_LIMIT_MS) });
    if (!response.ok) return { answer: unavailable(`${name} answered with error ${response.status}.`), retry: response.status >= 500 };
    let text = "";
    const reader = response.body?.getReader(), decoder = new TextDecoder();
    for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
      text += decoder.decode(part.value, { stream: true });
      if (text.length > largest) {
        await reader?.cancel();
        return { answer: invalid("The answer was far larger than expected."), retry: false };
      }
    }
    return { answer: { ok: true, text }, retry: false };
  } catch (error) {
    const late = error instanceof Error && error.name === "TimeoutError";
    return { answer: unavailable(late ? `${name} didn't answer in time.` : `We couldn't reach ${name}.`), retry: true };
  }
}

/** Asks a source, once more after a dropped connection, a slow answer or a fault at their end. Never throws. */
export async function ask(name: string, request: Request, { get = fetch, pauseMs = 1_000 }: Sender = {}) {
  const first = await attempt(name, request, get);
  if (!first.retry) return first.answer;
  await new Promise((resolve) => setTimeout(resolve, pauseMs));
  return (await attempt(name, request, get)).answer;
}

/** The body of an answer as JSON, or why it can't be read as that. */
export function parsed(text: string): { ok: true; body: unknown } | Failure {
  try { return { ok: true, body: JSON.parse(text) }; } catch { return invalid("The answer wasn't readable data."); }
}
