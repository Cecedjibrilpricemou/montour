import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { ReportsService } from './reports.service.js';

type Report = Awaited<ReturnType<ReportsService['report']>>;

const SERVICE_COLUMNS = [
  { header: 'Jour', key: 'serviceDay', width: 12 },
  { header: 'Service', key: 'name', width: 24 },
  { header: 'Arrivés', key: 'issued', width: 10 },
  { header: 'Servis', key: 'served', width: 10 },
  { header: 'Absents', key: 'noShow', width: 10 },
  { header: 'Annulés', key: 'cancelled', width: 10 },
  { header: 'Transférés', key: 'transferred', width: 11 },
  { header: 'Attente moy. (min)', key: 'avgWaitMinutes', width: 18 },
  { header: 'Service moy. (min)', key: 'avgServiceMinutes', width: 18 },
];

const AGENT_COLUMNS = [
  { header: 'Agent', key: 'fullName', width: 28 },
  { header: 'Servis', key: 'served', width: 10 },
  { header: 'Rejets', key: 'rejected', width: 10 },
  { header: 'Ignorés (30 s)', key: 'ignored', width: 14 },
  { header: 'Absents', key: 'noShow', width: 10 },
  { header: 'Service moy. (min)', key: 'avgServiceMinutes', width: 18 },
];

export function reportFileName(r: Report, ext: 'xlsx' | 'pdf') {
  const slug = r.agencyName
    .normalize('NFD')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  return `rapport-${slug}-${r.period.from}_${r.period.to}.${ext}`;
}

/** Rapport Excel : une feuille par service et par jour, une feuille par agent. */
export async function toXlsx(r: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'QMS';
  wb.created = new Date();
  for (const [name, columns, rows] of [
    ['Services', SERVICE_COLUMNS, r.services],
    ['Agents', AGENT_COLUMNS, r.agents],
  ] as const) {
    const ws = wb.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    ws.columns = columns.map((c) => ({ ...c }));
    ws.getRow(1).font = { bold: true };
    ws.addRows(rows as unknown as Record<string, unknown>[]);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Rapport PDF A4 : en-tête, tableau des services, tableau des agents. */
export function toPdf(r: Report): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      info: { Title: `Rapport ${r.agencyName}` },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc
      .font('Helvetica-Bold')
      .fontSize(16)
      .text(`Rapport d'activité — ${r.agencyName}`);
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#555')
      .text(
        `Période : du ${r.period.from} au ${r.period.to}   ·   Généré le ${new Date(r.generatedAt).toLocaleString('fr-FR')}`,
      );
    doc.moveDown().fillColor('#000');

    table(
      doc,
      'Par jour et par service',
      SERVICE_COLUMNS,
      r.services as unknown as Record<string, unknown>[],
    );
    doc.moveDown();
    table(
      doc,
      'Par agent',
      AGENT_COLUMNS,
      r.agents as unknown as Record<string, unknown>[],
    );
    doc.end();
  });
}

function table(
  doc: PDFKit.PDFDocument,
  title: string,
  columns: readonly { header: string; key: string; width: number }[],
  rows: Record<string, unknown>[],
) {
  const left = doc.page.margins.left;
  const usable = doc.page.width - left - doc.page.margins.right;
  const total = columns.reduce((a, c) => a + c.width, 0);
  const widths = columns.map((c) => (c.width / total) * usable);
  const line = (cells: string[], bold: boolean) => {
    if (doc.y > doc.page.height - doc.page.margins.bottom - 20) doc.addPage();
    const y = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    let x = left;
    cells.forEach((c, i) => {
      doc.text(c, x + 2, y, {
        width: widths[i] - 4,
        lineBreak: false,
        ellipsis: true,
      });
      x += widths[i];
    });
    doc.y = y + 14;
    doc
      .moveTo(left, doc.y - 2)
      .lineTo(left + usable, doc.y - 2)
      .strokeColor('#ddd')
      .lineWidth(0.5)
      .stroke();
  };

  doc.font('Helvetica-Bold').fontSize(12).text(title, left);
  doc.moveDown(0.3);
  line(
    columns.map((c) => c.header),
    true,
  );
  if (!rows.length) line(['Aucune activité sur la période'], false);
  for (const row of rows)
    line(
      columns.map((c) => cell(c.key, row[c.key])),
      false,
    );
}

/** Moyennes à la française : une décimale, virgule (24,0). */
function cell(key: string, v: unknown): string {
  if (typeof v === 'number' && key.startsWith('avg')) {
    return v.toLocaleString('fr-FR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  }
  return String(v ?? '');
}
