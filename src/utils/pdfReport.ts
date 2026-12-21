/**
 * Pure TypeScript PDF 1.4 report builder for TripSplit trip exports.
 *
 * Produces a valid multi-page binary PDF (`Uint8Array`) with zero external
 * dependencies and zero native code, so Web and mobile can download a real
 * `.pdf` file directly without opening a browser Print dialog.
 */

export interface PdfReportInput {
  tripName: string;
  summaryLine: string;
  toPayRows: { label: string; amount: string }[];
  balanceRows: { member: string; paid: string; share: string; net: string }[];
  expenseRows: {
    date: string;
    title: string;
    category: string;
    paidBy: string;
    amount: string;
  }[];
  paymentRows: {
    date: string;
    who: string;
    how: string;
    amount: string;
  }[];
}

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN_X = 42;
const TOP_Y = 748;
const BOTTOM_Y = 56;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const WIN_ANSI_MAP: Record<string, string> = {
  '\u20B1': 'PHP ',
  '\u20AC': '\x80',
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2212': '-',
  '\u2192': '->',
  '\u2026': '...',
  '\u2713': 'OK',
  '\u2714': 'OK',
  '\u00B7': '\xB7',
};

/** Normalizes arbitrary Unicode text into WinAnsi-safe PDF string bytes. */
export function sanitizePdfText(raw: string): string {
  let out = '';
  for (const ch of String(raw ?? '')) {
    const mapped = WIN_ANSI_MAP[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code >= 32 && code <= 126) {
      out += ch;
    } else if (code >= 160 && code <= 255) {
      out += ch;
    } else if (ch === '\t' || ch === '\n' || ch === '\r') {
      out += ' ';
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

const escapePdfLiteral = (text: string): string =>
  text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

/** Approximate Helvetica text width in points (slightly conservative to prevent collisions). */
const estimateWidth = (text: string, fontSize: number, bold: boolean): number => {
  const narrow = 'ilI1.,:;\'"|!jtfr() ';
  const wide = 'MWm@%&QGOD#';
  let units = 0;
  for (const ch of text) {
    if (narrow.includes(ch)) units += 0.32;
    else if (wide.includes(ch)) units += 0.82;
    else if (ch >= 'A' && ch <= 'Z') units += 0.68;
    else units += 0.54;
  }
  return units * fontSize * (bold ? 1.06 : 1);
};

const fitText = (raw: string, maxWidth: number, fontSize: number, bold: boolean): string => {
  const clean = sanitizePdfText(raw);
  if (estimateWidth(clean, fontSize, bold) <= maxWidth) return clean;
  let cut = clean.length;
  while (cut > 1 && estimateWidth(`${clean.slice(0, cut)}...`, fontSize, bold) > maxWidth) {
    cut -= 1;
  }
  return `${clean.slice(0, Math.max(1, cut)).trimEnd()}...`;
};

const rgbFill = (r: number, g: number, b: number) =>
  `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`;

const rgbStroke = (r: number, g: number, b: number) =>
  `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} RG`;

interface ColumnSpec {
  label: string;
  width: number;
  align?: 'left' | 'right';
}

/** Builds a clean, multi-page PDF 1.4 document as a `Uint8Array`. */
export function buildTripPdfBytes(input: PdfReportInput): Uint8Array {
  const pages: string[][] = [];
  let cmds: string[] = [];
  let y = TOP_Y;

  const startPage = (isFirst: boolean) => {
    cmds = [];
    pages.push(cmds);
    // Top TripSplit brand accent bar on every page.
    cmds.push(`${rgbFill(254, 187, 27)} 0 ${PAGE_H - 8} ${PAGE_W} 8 re f`);
    y = isFirst ? TOP_Y : TOP_Y + 6;
  };

  const drawText = (
    raw: string,
    x: number,
    baselineY: number,
    options: {
      size?: number;
      bold?: boolean;
      color?: [number, number, number];
      align?: 'left' | 'right';
      maxWidth?: number;
    } = {},
  ) => {
    const size = options.size ?? 10;
    const bold = options.bold ?? false;
    const [r, g, b] = options.color ?? [26, 26, 26];
    const text =
      options.maxWidth !== undefined
        ? fitText(raw, options.maxWidth, size, bold)
        : sanitizePdfText(raw);
    if (!text) return;
    const drawX =
      options.align === 'right' ? x - estimateWidth(text, size, bold) : x;
    cmds.push(
      `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgbFill(r, g, b)} 1 0 0 1 ${drawX.toFixed(2)} ${baselineY.toFixed(2)} Tm (${escapePdfLiteral(text)}) Tj ET`,
    );
  };

  const drawRect = (
    x: number,
    bottomY: number,
    w: number,
    h: number,
    color: [number, number, number],
  ) => {
    cmds.push(
      `${rgbFill(color[0], color[1], color[2])} ${x.toFixed(2)} ${bottomY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`,
    );
  };

  const drawLine = (
    x1: number,
    lineY: number,
    x2: number,
    color: [number, number, number] = [226, 226, 226],
    width = 0.6,
  ) => {
    cmds.push(
      `${width.toFixed(2)} w ${rgbStroke(color[0], color[1], color[2])} ${x1.toFixed(2)} ${lineY.toFixed(2)} m ${x2.toFixed(2)} ${lineY.toFixed(2)} l S`,
    );
  };

  const ensureSpace = (needed: number, onNewPage?: () => void) => {
    if (y - needed < BOTTOM_Y) {
      startPage(false);
      onNewPage?.();
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(52);
    y -= 14;
    drawText(title, MARGIN_X, y, { size: 12.5, bold: true, color: [20, 20, 20] });
    y -= 10;
  };

  const drawTableHeader = (columns: ColumnSpec[]) => {
    const headerH = 20;
    drawRect(MARGIN_X, y - headerH + 5, CONTENT_W, headerH, [244, 244, 246]);
    let cx = MARGIN_X + 6;
    for (const col of columns) {
      const colRight = cx + col.width - 8;
      drawText(col.label, col.align === 'right' ? colRight : cx, y - 8, {
        size: 8.5,
        bold: true,
        color: [90, 90, 96],
        align: col.align ?? 'left',
        maxWidth: col.width - 10,
      });
      cx += col.width;
    }
    y -= headerH + 2;
  };

  const drawTableRow = (
    columns: ColumnSpec[],
    values: string[],
    options: { boldLast?: boolean; striped?: boolean; repeatHeader?: boolean } = {},
  ) => {
    const rowH = 20;
    ensureSpace(rowH + 4, () => {
      if (options.repeatHeader) drawTableHeader(columns);
    });
    if (options.striped) {
      drawRect(MARGIN_X, y - rowH + 6, CONTENT_W, rowH, [250, 250, 251]);
    }
    let cx = MARGIN_X + 6;
    columns.forEach((col, idx) => {
      const isLast = idx === columns.length - 1;
      const colRight = cx + col.width - 8;
      drawText(values[idx] ?? '', col.align === 'right' ? colRight : cx, y - 8, {
        size: 9.2,
        bold: Boolean(options.boldLast && isLast),
        color: [34, 34, 38],
        align: col.align ?? 'left',
        maxWidth: col.width - 10,
      });
      cx += col.width;
    });
    drawLine(MARGIN_X, y - rowH + 6, MARGIN_X + CONTENT_W);
    y -= rowH;
  };

  // Start Page 1
  startPage(true);

  // Header block
  drawText('TRIPSPLIT REPORT', MARGIN_X, y, { size: 8.5, bold: true, color: [168, 120, 8] });
  y -= 24;
  drawText(input.tripName || 'Trip Report', MARGIN_X, y, {
    size: 21,
    bold: true,
    color: [20, 20, 20],
    maxWidth: CONTENT_W,
  });
  y -= 17;
  drawText(input.summaryLine, MARGIN_X, y, {
    size: 9.5,
    color: [110, 110, 118],
    maxWidth: CONTENT_W,
  });
  y -= 12;
  drawLine(MARGIN_X, y, MARGIN_X + CONTENT_W, [254, 187, 27], 1.5);
  y -= 6;

  // 1. Still to pay
  drawSectionHeading('Still to pay');
  const toPayCols: ColumnSpec[] = [
    { label: 'Who', width: CONTENT_W - 120, align: 'left' },
    { label: 'Amount', width: 120, align: 'right' },
  ];
  drawTableHeader(toPayCols);
  if (input.toPayRows.length === 0) {
    drawTableRow(toPayCols, ['Everyone is settled.', '']);
  } else {
    input.toPayRows.forEach((entry, idx) => {
      drawTableRow(toPayCols, [entry.label, entry.amount], {
        boldLast: true,
        striped: idx % 2 === 1,
        repeatHeader: true,
      });
    });
  }

  // 2. Balances
  drawSectionHeading('Balances');
  const balCols: ColumnSpec[] = [
    { label: 'Member', width: 178, align: 'left' },
    { label: 'Paid upfront', width: 105, align: 'right' },
    { label: 'Share', width: 105, align: 'right' },
    { label: 'Net', width: CONTENT_W - 388, align: 'right' },
  ];
  drawTableHeader(balCols);
  input.balanceRows.forEach((entry, idx) => {
    drawTableRow(balCols, [entry.member, entry.paid, entry.share, entry.net], {
      boldLast: true,
      striped: idx % 2 === 1,
      repeatHeader: true,
    });
  });

  // 3. Expenses
  drawSectionHeading('Expenses');
  const expCols: ColumnSpec[] = [
    { label: 'Date', width: 88, align: 'left' },
    { label: 'Title', width: 162, align: 'left' },
    { label: 'Category', width: 82, align: 'left' },
    { label: 'Paid by', width: 106, align: 'left' },
    { label: 'Amount', width: CONTENT_W - 438, align: 'right' },
  ];
  drawTableHeader(expCols);
  if (input.expenseRows.length === 0) {
    drawTableRow(expCols, ['No expenses recorded.', '', '', '', '']);
  } else {
    input.expenseRows.forEach((entry, idx) => {
      drawTableRow(
        expCols,
        [entry.date, entry.title, entry.category, entry.paidBy, entry.amount],
        {
          boldLast: true,
          striped: idx % 2 === 1,
          repeatHeader: true,
        },
      );
    });
  }

  // 4. Payments
  drawSectionHeading('Payments');
  const payCols: ColumnSpec[] = [
    { label: 'Date', width: 84, align: 'left' },
    { label: 'Who', width: 184, align: 'left' },
    { label: 'How', width: 168, align: 'left' },
    { label: 'Amount', width: CONTENT_W - 436, align: 'right' },
  ];
  drawTableHeader(payCols);
  if (input.paymentRows.length === 0) {
    drawTableRow(payCols, ['No payments recorded.', '', '', '']);
  } else {
    input.paymentRows.forEach((entry, idx) => {
      drawTableRow(payCols, [entry.date, entry.who, entry.how, entry.amount], {
        boldLast: true,
        striped: idx % 2 === 1,
        repeatHeader: true,
      });
    });
  }

  // Add subtle page footers to every page.
  const totalPages = pages.length;
  pages.forEach((pageCmds, pageIndex) => {
    const footer = `TripSplit  \xB7  Page ${pageIndex + 1} of ${totalPages}`;
    pageCmds.push(
      `0.5 w ${rgbStroke(230, 230, 230)} ${MARGIN_X} 38 m ${PAGE_W - MARGIN_X} 38 l S`,
      `BT /F1 8 Tf ${rgbFill(135, 135, 142)} 1 0 0 1 ${MARGIN_X} 25 Tm (${escapePdfLiteral(footer)}) Tj ET`,
    );
  });

  // Assemble PDF 1.4 objects:
  // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold, then pairs of (Page, ContentStream).
  const objects: string[] = [];
  const pageObjNums: number[] = [];
  const firstPageObj = 5;

  for (let i = 0; i < totalPages; i++) {
    pageObjNums.push(firstPageObj + i * 2);
  }

  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(
    `<< /Type /Pages /Count ${totalPages} /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] >>`,
  );
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.push(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  );

  for (let i = 0; i < totalPages; i++) {
    const contentObjNum = firstPageObj + i * 2 + 1;
    const stream = pages[i].join('\n');
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }

  // Build final binary buffer with exact byte offsets for xref.
  const parts: string[] = [];
  let offset = 0;
  const push = (chunk: string) => {
    parts.push(chunk);
    offset += chunk.length;
  };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const offsets: number[] = [0];
  objects.forEach((body, idx) => {
    offsets.push(offset);
    push(`${idx + 1} 0 obj\n${body}\nendobj\n`);
  });

  const xrefOffset = offset;
  push(`xref\n0 ${objects.length + 1}\n`);
  push('0000000000 65535 f \n');
  for (let i = 1; i <= objects.length; i++) {
    push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  push(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const raw = parts.join('');
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i) & 0xff;
  }
  return bytes;
}
