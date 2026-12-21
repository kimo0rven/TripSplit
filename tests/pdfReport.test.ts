import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { buildTripPdfBytes, sanitizePdfText } from '../src/utils/pdfReport.ts';

const toLatin1 = (bytes: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
};

describe('pdfReport', () => {
  test('normalizes peso signs, arrows, and quotes cleanly for WinAnsi PDF fonts', () => {
    assert.equal(sanitizePdfText('₱8,270.94 · Kim → Panda’s'), 'PHP 8,270.94 \xB7 Kim -> Panda\'s');
  });

  test('produces a valid PDF 1.4 binary with exact xref offsets and multi-page pagination', () => {
    const manyExpenses = Array.from({ length: 45 }, (_, i) => ({
      date: `Dec ${1 + (i % 20)}, 2026`,
      title: `Expense item #${i + 1} (group)`,
      category: 'Food',
      paidBy: 'Kim Valencia',
      amount: `₱${(100 + i * 25).toFixed(2)}`,
    }));

    const bytes = buildTripPdfBytes({
      tripName: 'Christmas 2026',
      summaryLine: '4 members · 45 expenses · total ₱29,250.00 · 1 payments counted',
      toPayRows: [{ label: 'Panda pays Kim', amount: '₱737.23' }],
      balanceRows: [
        { member: 'Kim Valencia', paid: '₱20,000.00', share: '₱10,000.00', net: 'is owed ₱10,000.00' },
        { member: 'Panda Lee', paid: '₱9,250.00', share: '₱10,000.00', net: 'owes ₱750.00' },
      ],
      expenseRows: manyExpenses,
      paymentRows: [
        { date: 'Dec 20, 2026', who: 'Panda -> Kim', how: 'Cash · Confirmed', amount: '₱500.00' },
      ],
    });

    const text = toLatin1(bytes);
    assert.ok(text.startsWith('%PDF-1.4\n'));
    assert.ok(text.endsWith('%%EOF\n'));

    // Multi-page: 45 expenses must spill onto at least 2 pages.
    assert.ok(text.includes('/Count 2') || text.includes('/Count 3'));
    assert.ok(text.includes('Christmas 2026'));
    assert.ok(text.includes('PHP 737.23'));

    // Verify startxref points directly at the `xref` keyword byte offset.
    const match = /startxref\n(\d+)\n%%EOF/.exec(text);
    assert.ok(match);
    const xrefPos = Number(match[1]);
    assert.equal(text.slice(xrefPos, xrefPos + 4), 'xref');
  });
});
