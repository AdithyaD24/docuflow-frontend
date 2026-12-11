/**
 * Builds a valid multi-page PDF in memory (no dependencies) for viewer E2E tests.
 *
 * Like the backend's ingest output (backend DECISIONS D-039), the catalog, page tree and page
 * dictionaries are packed into one object stream at the start of the file, followed by the
 * page content streams and a cross-reference stream. Content streams are padded so the file
 * has a realistic size.
 */
export function makePdf(pageCount: number, { rotateEvery = 0, padBytes = 8_000 } = {}): Buffer {
  const n = pageCount;
  const catalog = 1;
  const pages = 2;
  const font = 3;
  const pageId = (i: number) => 4 + i; // i is 0-based
  const contentId = (i: number) => 4 + n + i;
  const objStm = 4 + 2 * n;
  const xrefId = objStm + 1;
  const size = xrefId + 1;

  // Packed (non-stream) objects.
  const packed: [number, string][] = [
    [catalog, `<< /Type /Catalog /Pages ${pages} 0 R >>`],
    [
      pages,
      `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${pageId(i)} 0 R`).join(" ")}] /Count ${n} >>`,
    ],
    [font, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"],
  ];
  for (let i = 0; i < n; i++) {
    const rotate = rotateEvery && (i + 1) % rotateEvery === 0 ? " /Rotate 90" : "";
    packed.push([
      pageId(i),
      `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 612 792]${rotate} /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${contentId(i)} 0 R >>`,
    ]);
  }
  let header = "";
  let body = "";
  for (const [id, text] of packed) {
    header += `${id} ${body.length} `;
    body += `${text}\n`;
  }
  const stmData = header + "\n" + body;

  const chunks: Buffer[] = [];
  let pos = 0;
  const offsets = new Map<number, number>();
  const write = (s: string | Buffer) => {
    const b = typeof s === "string" ? Buffer.from(s, "latin1") : s;
    chunks.push(b);
    pos += b.length;
  };
  write("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n");
  offsets.set(objStm, pos);
  write(
    `${objStm} 0 obj\n<< /Type /ObjStm /N ${packed.length} /First ${header.length + 1} /Length ${stmData.length} >>\nstream\n${stmData}\nendstream\nendobj\n`,
  );
  for (let i = 0; i < n; i++) {
    const p = i + 1;
    const ops = [
      `BT /F1 36 Tf 72 700 Td (Page ${p}) Tj ET`,
      `BT /F1 12 Tf 72 660 Td (Section ${p}: quarterly revenue and the needle in a haystack.) Tj ET`,
      ...Array.from(
        { length: 20 },
        (_, k) =>
          `BT /F1 10 Tf 72 ${630 - k * 18} Td (Line ${k + 1} of page ${p}. Lorem ipsum dolor sit amet, consectetur adipiscing elit.) Tj ET`,
      ),
      "0.2 0.4 0.8 RG 4 w 72 80 m 540 80 l S",
      // Content-stream comment: stands in for images.
      `% ${"x".repeat(padBytes)}`,
    ].join("\n");
    offsets.set(contentId(i), pos);
    write(
      `${contentId(i)} 0 obj\n<< /Length ${ops.length} >>\nstream\n${ops}\nendstream\nendobj\n`,
    );
  }

  // Cross-reference stream: /W [1 4 2] → type, field 2 (offset or object stream), field 3.
  const xrefOffset = pos;
  offsets.set(xrefId, xrefOffset);
  const rows = Buffer.alloc(size * 7);
  const row = (id: number, type: number, f2: number, f3: number) => {
    rows.writeUInt8(type, id * 7);
    rows.writeUInt32BE(f2, id * 7 + 1);
    rows.writeUInt16BE(f3, id * 7 + 5);
  };
  row(0, 0, 0, 0xffff);
  packed.forEach(([id], index) => row(id, 2, objStm, index));
  for (const [id, offset] of offsets) row(id, 1, offset, 0);
  write(
    `${xrefId} 0 obj\n<< /Type /XRef /Size ${size} /W [1 4 2] /Root ${catalog} 0 R /Length ${rows.length} >>\nstream\n`,
  );
  write(rows);
  write(`\nendstream\nendobj\nstartxref\n${xrefOffset}\n%%EOF\n`);
  return Buffer.concat(chunks);
}
