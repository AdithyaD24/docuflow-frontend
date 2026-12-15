/**
 * Minimal Server-Sent Events parser for the chat answer stream (backend D-068). The answer
 * is a POST, so `EventSource` can't be used; the response body is read and parsed here.
 */

export interface SseEvent {
  event: string;
  data: string;
}

/**
 * Parse the complete events in `buffer`. Returns them and the unfinished tail, which the
 * caller prepends to the next chunk. Comment lines (`: ping`) are skipped.
 */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n?/g, "\n");
  const blocks = normalized.split("\n\n");
  const rest = blocks.pop() ?? "";
  const events: SseEvent[] = [];
  for (const block of blocks) {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    if (data.length) events.push({ event, data: data.join("\n") });
  }
  return { events, rest };
}
