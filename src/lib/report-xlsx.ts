import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { reportDate, type BusinessReport } from "@/lib/business-report";
import type { ReportPeriod } from "@/lib/report-period";

const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRelationships = "http://schemas.openxmlformats.org/package/2006/relationships";
const drawing = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
const xml = (body: string) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body;
const safe = (value: string) => Array.from(value).filter(character => {
  const code = character.codePointAt(0)!;
  return code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0xD7FF) ||
    (code >= 0xE000 && code <= 0xFFFD) || code >= 0x10000;
}).join("").replace(/[<>&"']/g, character => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[character]!);

function zip(files: Map<string, Buffer | string>) {
  const local: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  let directoryLength = 0;
  for (const [path, content] of files) {
    const name = Buffer.from(path);
    const data = typeof content === "string" ? Buffer.from(content) : content;
    const compressed = deflateRawSync(data);
    const checksum = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(33, 12); // DOS date 1980-01-01
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    local.push(header, name, compressed);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    header.copy(record, 6, 4);
    record.writeUInt32LE(offset, 42);
    directory.push(record, name);
    directoryLength += record.length + name.length;
    offset += header.length + name.length + compressed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directoryLength, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...directory, end]);
}

function relationships(entries: [string, string, string][]) {
  return xml(`<Relationships xmlns="${packageRelationships}">${entries.map(([id, type, target]) =>
    `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join("")}</Relationships>`);
}

type SheetCell = { value: string | number | null; style?: number };
function sheet(rows: SheetCell[][], widths: number[], headerRow?: number, logo = false) {
  const column = (index: number) => {
    const value = index + 1;
    return (value > 26 ? String.fromCharCode(64 + Math.floor((value - 1) / 26)) : "") + String.fromCharCode(65 + index % 26);
  };
  return xml(`<worksheet xmlns="${spreadsheet}" xmlns:r="${office}">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <sheetViews><sheetView workbookViewId="0">${headerRow ? `<pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/>` : ""}</sheetView></sheetViews>
  <cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>
  <sheetData>${rows.map((row, index) => `<row r="${index + 1}">${row.map(({ value, style }, col) => {
    if (value === null) return "";
    const ref = `${column(col)}${index + 1}`;
    return typeof value === "number"
      ? `<c r="${ref}" s="${style ?? 0}"><v>${Number.isFinite(value) ? value : ""}</v></c>`
      : `<c r="${ref}" s="${style ?? 0}" t="inlineStr"><is><t xml:space="preserve">${safe(value)}</t></is></c>`;
  }).join("")}</row>`).join("")}</sheetData>
  ${headerRow && rows.length > headerRow ? `<autoFilter ref="A${headerRow}:${column(widths.length - 1)}${rows.length}"/>` : ""}
  <pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.15" footer="0.15"/>
  <pageSetup paperSize="9" orientation="${widths.length > 7 ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/>
  <headerFooter><oddFooter>&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>
  ${logo ? '<drawing r:id="rId1"/>' : ""}
  </worksheet>`);
}

const styles = xml(`<styleSheet xmlns="${spreadsheet}">
  <fonts count="3"><font><sz val="11"/><name val="Calibri"/></font>
  <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  <font><b/><sz val="17"/><color rgb="FF27451F"/><name val="Calibri"/></font></fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FF27451F"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`);

export async function businessWorkbook(report: BusinessReport, period: ReportPeriod, ownerName: string) {
  const files = new Map<string, Buffer | string>();
  const names = ["Report", ...report.tables.map(table => table.title.slice(0, 31))];
  const captions = [
    "Business performance report", report.businessName, [report.contact, report.address].filter(Boolean).join(" · "),
    `${period.start} to ${period.end} · Africa/Nairobi`,
    `Generated ${reportDate(period.now)} by ${ownerName}`,
    period.pending ? "Future dates in the period are pending." : "",
  ];
  files.set("[Content_Types].xml", xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>
    <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
    <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
    <Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>
    ${names.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}
    </Types>`));
  files.set("_rels/.rels", relationships([["rId1", `${office}/officeDocument`, "xl/workbook.xml"]]));
  files.set("xl/workbook.xml", xml(`<workbook xmlns="${spreadsheet}" xmlns:r="${office}">
    <bookViews><workbookView/></bookViews><sheets>${names.map((name, index) =>
      `<sheet name="${safe(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets>
    </workbook>`));
  files.set("xl/_rels/workbook.xml.rels", relationships([
    ...names.map((_, index): [string, string, string] => [`rId${index + 1}`, `${office}/worksheet`, `worksheets/sheet${index + 1}.xml`]),
    ["rIdStyles", `${office}/styles`, "styles.xml"],
  ]));
  files.set("xl/styles.xml", styles);
  files.set("xl/worksheets/sheet1.xml", sheet([
    ...captions.map((value, index) => [{ value, style: index === 0 ? 3 : 0 }]),
    [],
    [{ value: "Sections", style: 1 }],
    ...report.tables.map(table => [{ value: table.title }]),
  ], [69, 15, 15], undefined, true));
  const png = await readFile(join(process.cwd(), "public", "brand", "huhi-emblem.png"));
  const width = 760000;
  const height = Math.round(width * png.readUInt32BE(20) / png.readUInt32BE(16));
  files.set("xl/media/huhi-emblem.png", png);
  files.set("xl/worksheets/_rels/sheet1.xml.rels", relationships([["rId1", `${office}/drawing`, "../drawings/drawing1.xml"]]));
  files.set("xl/drawings/_rels/drawing1.xml.rels", relationships([["rId1", `${office}/image`, "../media/huhi-emblem.png"]]));
  files.set("xl/drawings/drawing1.xml", xml(`<xdr:wsDr xmlns:xdr="${drawing}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${office}">
    <xdr:oneCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>20000</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>20000</xdr:rowOff></xdr:from>
    <xdr:ext cx="${width}" cy="${height}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="HUHI Energy logo"/><xdr:cNvPicPr/></xdr:nvPicPr>
    <xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
    <xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
    </xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`));

  for (const [index, table] of report.tables.entries()) {
    const widths = table.headers.map(header => Math.max(17, Math.min(46, header.length + 5)));
    const rows: SheetCell[][] = [[{ value: table.title, style: 3 }]];
    if (table.note) rows.push([{ value: table.note }]);
    const headerRow = rows.length + 1;
    rows.push(table.headers.map(value => ({ value, style: 1 })));
    for (const row of table.rows) {
      rows.push(table.headers.map((header, column) => {
        const cell = row[column];
        const decimal = /\((KES|%)\)/.test(header) || (table.id === "financial" && column === 1 && /\((KES|%)\)/.test(String(row[0])));
        return { value: typeof cell === "object" && cell !== null ? cell.label : cell ?? null, style: decimal ? 2 : 0 };
      }));
    }
    files.set(`xl/worksheets/sheet${index + 2}.xml`, sheet(rows, widths, headerRow));
  }
  return zip(files);
}
