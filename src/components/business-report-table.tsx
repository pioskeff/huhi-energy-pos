import Link from "next/link";
import type { ReportTable } from "@/lib/business-report";

const number = new Intl.NumberFormat("en-KE", { maximumFractionDigits: 2 });
const money = new Intl.NumberFormat("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function BusinessReportTable({ table }: { table: ReportTable }) {
  return (
    <section id={table.id} className="card business-section" aria-labelledby={`${table.id}-title`}>
      <header className="section-head">
        <h2 id={`${table.id}-title`}>{table.title}</h2>
        {table.note && <p className="subtle">{table.note}</p>}
      </header>
      {table.rows.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label={table.title}>
        <table>
          <thead><tr>{table.headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
          <tbody>{table.rows.map((row, index) => <tr key={index}>{table.headers.map((header, column) => {
            const cell = row[column];
            const moneyCell = header.includes("(KES)") || (table.id === "financial" && column === 1 && String(row[0]).includes("(KES)"));
            return <td key={header} className={typeof cell === "number" ? "report-number" : undefined}>
              {typeof cell === "object" && cell !== null ? <Link className="table-link" href={cell.href}>{cell.label}</Link>
                : typeof cell === "number" ? (moneyCell ? money : number).format(cell) : cell ?? "—"}
            </td>;
          })}</tr>)}</tbody>
        </table>
      </div> : <p className="business-empty subtle">No records in the selected period.</p>}
    </section>
  );
}
