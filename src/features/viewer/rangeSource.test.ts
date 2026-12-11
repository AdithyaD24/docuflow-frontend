import { RangeFetchError, RangeSource, type ViewSource } from "./rangeSource";

function partial(bytes: number[], start: number, total: number): Response {
  return new Response(new Uint8Array(bytes), {
    status: 206,
    headers: { "Content-Range": `bytes ${start}-${start + bytes.length - 1}/${total}` },
  });
}

function setup(responses: (Response | Error)[], opts: { ttl?: number } = {}) {
  let n = 0;
  let clock = 0;
  const provider = vi.fn((): Promise<ViewSource> =>
    Promise.resolve({
      url: `https://s3/doc?sig=${++n}`,
      expires_in: opts.ttl ?? 300,
      version_number: 1,
      size_bytes: 1000,
    }),
  );
  const fetchImpl = vi.fn((...args: [url: string, init?: RequestInit]) => {
    expect(args[0]).toMatch(/^https:/);
    const next = responses.shift();
    if (!next) return Promise.reject(new Error("unexpected fetch"));
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  const source = new RangeSource(provider, {
    fetchImpl: fetchImpl as unknown as typeof fetch,
    now: () => clock,
    sleep: () => Promise.resolve(),
  });
  return {
    source,
    provider,
    fetchImpl,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe("RangeSource", () => {
  it("requests an inclusive byte range and learns the length", async () => {
    const { source, fetchImpl, provider } = setup([partial([1, 2, 3], 10, 5000)]);
    const bytes = await source.fetchRange(10, 13);
    expect([...bytes]).toEqual([1, 2, 3]);
    expect(provider).toHaveBeenCalledTimes(1);
    const init = fetchImpl.mock.calls[0]?.[1];
    expect(init?.headers).toEqual({ Range: "bytes=10-12" });
    expect(source.length).toBe(5000);
  });

  it("reuses the URL until it nears expiry, then renews it", async () => {
    const { source, provider, advance } = setup([
      partial([1], 0, 9),
      partial([2], 1, 9),
      partial([3], 2, 9),
    ]);
    await source.fetchRange(0, 1);
    advance(60_000);
    await source.fetchRange(1, 2);
    expect(provider).toHaveBeenCalledTimes(1);
    advance(250_000); // within the renew margin of the 300 s expiry
    await source.fetchRange(2, 3);
    expect(provider).toHaveBeenCalledTimes(2);
  });

  it("renews once and retries when storage says the URL expired", async () => {
    const { source, provider, fetchImpl } = setup([
      new Response(null, { status: 403 }),
      partial([7], 0, 1),
    ]);
    expect([...(await source.fetchRange(0, 1))]).toEqual([7]);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[1]?.[0]).toContain("sig=2");
  });

  it("gives up after a second 403", async () => {
    const { source } = setup([
      new Response(null, { status: 403 }),
      new Response(null, { status: 403 }),
    ]);
    await expect(source.fetchRange(0, 1)).rejects.toMatchObject({ status: 403 });
  });

  it("retries network errors and 5xx", async () => {
    const { source } = setup([
      new TypeError("offline"),
      new Response(null, { status: 503 }),
      partial([9], 0, 1),
    ]);
    expect([...(await source.fetchRange(0, 1))]).toEqual([9]);
  });

  it("fails after exhausting retries", async () => {
    const { source } = setup([new TypeError("a"), new TypeError("b"), new TypeError("c")]);
    await expect(source.fetchRange(0, 1)).rejects.toBeInstanceOf(RangeFetchError);
  });

  it("slices a full 200 response when Range is ignored", async () => {
    const { source } = setup([new Response(new Uint8Array([0, 1, 2, 3, 4]), { status: 200 })]);
    expect([...(await source.fetchRange(1, 3))]).toEqual([1, 2]);
  });

  it("shares one renewal between concurrent requests", async () => {
    const { source, provider } = setup([partial([1], 0, 2), partial([2], 1, 2)]);
    await Promise.all([source.fetchRange(0, 1), source.fetchRange(1, 2)]);
    expect(provider).toHaveBeenCalledTimes(1);
  });
});
