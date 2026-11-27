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

const cellStyle = { normal: 0, header: 1, decimal: 2, title: 3, note: 4, link: 5, label: 6, money: 7, weight: 8, unavailable: 9, alternate: 10, alternateDecimal: 11, text: 12, alternateText: 13 };
const column = (index: number) => {
  const value = index + 1;
  return (value > 26 ? String.fromCharCode(64 + Math.floor((value - 1) / 26)) : "") + String.fromCharCode(65 + index % 26);
};
const sheetReference = (name: string) => `'${name.replaceAll("'", "''")}'`;
type SheetCell = { value: string | number | null; style?: number };
type SheetOptions = {
  headerRow?: number;
  logo?: boolean;
  merges?: string[];
  heights?: Record<number, number>;
  links?: { ref: string; sheet: string }[];
  hasData?: boolean;
};
function sheet(rows: SheetCell[][], widths: number[], { headerRow, logo, merges, heights, links, hasData }: SheetOptions = {}) {
  return xml(`<worksheet xmlns="${spreadsheet}" xmlns:r="${office}">
  <sheetPr>${logo ? '<tabColor rgb="FF27451F"/>' : ""}<pageSetUpPr fitToPage="1"/></sheetPr>
  <sheetViews><sheetView showGridLines="0" workbookViewId="0">${headerRow ? `<pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/>` : ""}</sheetView></sheetViews>
  <cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>
  <sheetData>${rows.map((row, index) => `<row r="${index + 1}"${heights?.[index + 1] ? ` ht="${heights[index + 1]}" customHeight="1"` : ""}>${row.map(({ value, style }, col) => {
    const ref = `${column(col)}${index + 1}`;
    if (value === null) return style === undefined ? "" : `<c r="${ref}" s="${style}"/>`;
    return typeof value === "number"
      ? `<c r="${ref}" s="${style ?? 0}"><v>${Number.isFinite(value) ? value : ""}</v></c>`
      : `<c r="${ref}" s="${style ?? 0}" t="inlineStr"><is><t xml:space="preserve">${safe(value)}</t></is></c>`;
  }).join("")}</row>`).join("")}</sheetData>
  ${headerRow && hasData ? `<autoFilter ref="A${headerRow}:${column(widths.length - 1)}${rows.length}"/>` : ""}
  ${merges?.length ? `<mergeCells count="${merges.length}">${merges.map(ref => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>` : ""}
  ${links?.length ? `<hyperlinks>${links.map(link => `<hyperlink ref="${link.ref}" location="${safe(sheetReference(link.sheet))}!A1"/>`).join("")}</hyperlinks>` : ""}
  <pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.15" footer="0.15"/>
  <pageSetup paperSize="9" orientation="${widths.length > 7 ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="${logo ? 1 : 0}"/>
  <headerFooter><oddFooter>&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>
  ${logo ? '<drawing r:id="rId1"/>' : ""}
  </worksheet>`);
}

const styles = xml(`<styleSheet xmlns="${spreadsheet}">
  <numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;KES &quot;#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0&quot; kg&quot;"/></numFmts>
  <fonts count="6"><font><sz val="11"/><name val="Calibri"/></font>
  <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  <font><b/><sz val="17"/><color rgb="FF27451F"/><name val="Calibri"/></font>
  <font><i/><sz val="10"/><color rgb="FF475569"/><name val="Calibri"/></font>
  <font><u/><sz val="11"/><color rgb="FF23618C"/><name val="Calibri"/></font>
  <font><b/><sz val="15"/><color rgb="FF27451F"/><name val="Calibri"/></font></fonts>
  <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FF27451F"/><bgColor indexed="64"/></patternFill></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FFF1F6EE"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="14"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment indent="1" vertical="center"/></xf>
    <xf numFmtId="164" fontId="5" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" indent="1" vertical="center"/></xf>
    <xf numFmtId="165" fontId="5" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" indent="1" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment indent="1" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>
    <xf numFmtId="4" fontId="0" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment wrapText="1"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`);

export async function businessWorkbook(report: BusinessReport, period: ReportPeriod, ownerName: string) {
  const files = new Map<string, Buffer | string>();
  const names = ["Report", ...report.tables.map(table => table.title.slice(0, 31))];
  const definedNames: string[] = [];
  function definePrintRanges(index: number, columns: number, rows: number, headerRow?: number) {
    const target = safe(sheetReference(names[index]));
    definedNames.push(`<definedName name="_xlnm.Print_Area" localSheetId="${index}">${target}!$A$1:$${column(columns - 1)}$${rows}</definedName>`);
    if (headerRow) definedNames.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${index}">${target}!$${headerRow}:$${headerRow}</definedName>`);
  }
  const captions = [
    report.businessName, [report.contact, report.address].filter(Boolean).join(" · "),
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
  files.set("xl/_rels/workbook.xml.rels", relationships([
    ...names.map((_, index): [string, string, string] => [`rId${index + 1}`, `${office}/worksheet`, `worksheets/sheet${index + 1}.xml`]),
    ["rIdStyles", `${office}/styles`, "styles.xml"],
  ]));
  files.set("xl/styles.xml", styles);
  const coverWidths = [27, 27, 27, 27];
  const cover: SheetCell[][] = [[], [{ value: "Business performance report", style: cellStyle.title }]];
  const coverHeights: Record<number, number> = { 1: 10, 2: 28 };
  const coverMerges = ["A2:C2"];
  for (const value of captions.filter(Boolean)) {
    cover.push([{ value, style: cellStyle.note }]);
    coverHeights[cover.length] = value.length > 85 ? 30 : 17;
    coverMerges.push(`A${cover.length}:C${cover.length}`);
  }
  cover.push([]);
  const { net, grossProfit, operatingProfit, kg, costBasis } = report.insights;
  const available = period.from <= period.now;
  const money = (minor: number | null): SheetCell => available && minor !== null
    ? { value: minor / 100, style: cellStyle.money }
    : { value: "Unavailable", style: cellStyle.unavailable };
  cover.push(["Net sales", "Gross profit", "Operating profit", "LPG sold"].map(value => ({ value, style: cellStyle.label })));
  coverHeights[cover.length] = 20;
  cover.push([money(net), money(grossProfit), money(operatingProfit),
    available ? { value: kg, style: cellStyle.weight } : { value: "Unavailable", style: cellStyle.unavailable }]);
  coverHeights[cover.length] = 26;
  if (available) {
    cover.push([{ value: `Profit cost basis · ${costBasis}`, style: cellStyle.note }]);
    coverMerges.push(`A${cover.length}:D${cover.length}`);
  }
  cover.push([], [{ value: "Report sections", style: cellStyle.header }, ...coverWidths.slice(1).map(() => ({ value: null, style: cellStyle.header }))]);
  coverHeights[cover.length] = 21;
  coverMerges.push(`A${cover.length}:D${cover.length}`);
  const sectionNames = names.slice(1);
  const columnBreak = Math.ceil(sectionNames.length / 2);
  const links: { ref: string; sheet: string }[] = [];
  for (let index = 0; index < columnBreak; index++) {
    const left = sectionNames[index];
    const right = sectionNames[index + columnBreak];
    cover.push([{ value: left, style: cellStyle.link }, { value: null },
      { value: right ?? null, style: cellStyle.link }]);
    const row = cover.length;
    coverHeights[row] = 19;
    coverMerges.push(`A${row}:B${row}`, `C${row}:D${row}`);
    links.push({ ref: `A${row}`, sheet: left });
    if (right) links.push({ ref: `C${row}`, sheet: right });
  }
  files.set("xl/worksheets/sheet1.xml", sheet(cover, coverWidths, { logo: true, merges: coverMerges, heights: coverHeights, links }));
  definePrintRanges(0, coverWidths.length, cover.length);
  const png = await readFile(join(process.cwd(), "public", "brand", "huhi-emblem.png"));
  const width = 760000;
  const height = Math.round(width * png.readUInt32BE(20) / png.readUInt32BE(16));
  files.set("xl/media/huhi-emblem.png", png);
  files.set("xl/worksheets/_rels/sheet1.xml.rels", relationships([["rId1", `${office}/drawing`, "../drawings/drawing1.xml"]]));
  files.set("xl/drawings/_rels/drawing1.xml.rels", relationships([["rId1", `${office}/image`, "../media/huhi-emblem.png"]]));
  files.set("xl/drawings/drawing1.xml", xml(`<xdr:wsDr xmlns:xdr="${drawing}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${office}">
    <xdr:oneCellAnchor><xdr:from><xdr:col>3</xdr:col><xdr:colOff>520000</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
    <xdr:ext cx="${width}" cy="${height}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="HUHI Energy logo"/><xdr:cNvPicPr/></xdr:nvPicPr>
    <xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
    <xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
    </xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`));

  for (const [index, table] of report.tables.entries()) {
    const rowsOfValues = table.rows.map(row => table.headers.map((_, index) => {
      const cell = row[index];
      return typeof cell === "object" && cell !== null ? cell.label : cell ?? null;
    }));
    const widths = table.headers.map((header, index) => {
      let width = Math.max(15, header.length + 4);
      for (const row of rowsOfValues) {
        const value = row[index];
        if (typeof value === "string") width = Math.max(width, value.length + 2);
      }
      return Math.min(42, width);
    });
    const lastColumn = column(widths.length - 1);
    const rows: SheetCell[][] = [[{ value: table.title, style: cellStyle.title }]];
    const merges = [`A1:${lastColumn}1`];
    const heights: Record<number, number> = { 1: 28 };
    if (table.note) {
      rows.push([{ value: table.note, style: cellStyle.note }]);
      merges.push(`A2:${lastColumn}2`);
      const sheetWidth = widths.reduce((total, width) => total + width, 0);
      heights[2] = 16 * Math.ceil(table.note.length / (0.85 * sheetWidth)) + 4;
    }
    const headerRow = rows.length + 1;
    rows.push(table.headers.map(value => ({ value, style: cellStyle.header })));
    heights[headerRow] = 27;
    for (const [rowIndex, row] of rowsOfValues.entries()) {
      const rowStyles = rowIndex % 2
        ? { decimal: cellStyle.alternateDecimal, plain: cellStyle.alternate, text: cellStyle.alternateText }
        : { decimal: cellStyle.decimal, plain: cellStyle.normal, text: cellStyle.text };
      rows.push(table.headers.map((header, column) => {
        const value = row[column];
        const decimal = /\((KES|%)\)/.test(header) || (table.id === "financial" && column === 1 && /\((KES|%)\)/.test(String(row[0])));
        return { value, style: typeof value === "string" ? rowStyles.text : decimal ? rowStyles.decimal : rowStyles.plain };
      }));
    }
    if (!table.rows.length) {
      rows.push([{ value: "No records in the selected period.", style: cellStyle.note }]);
      merges.push(`A${rows.length}:${lastColumn}${rows.length}`);
      heights[rows.length] = 23;
    }
    const hasData = table.rows.length > 0;
    files.set(`xl/worksheets/sheet${index + 2}.xml`, sheet(rows, widths, { headerRow, merges, heights, hasData }));
    definePrintRanges(index + 1, widths.length, rows.length, hasData ? headerRow : undefined);
  }
  files.set("xl/workbook.xml", xml(`<workbook xmlns="${spreadsheet}" xmlns:r="${office}">
    <bookViews><workbookView/></bookViews><sheets>${names.map((name, index) =>
      `<sheet name="${safe(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets>
    <definedNames>${definedNames.join("")}</definedNames>
    </workbook>`));
  return zip(files);
}
