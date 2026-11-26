import { requireActiveOwner } from "@/lib/auth";
import { loadBusinessReport, reportSelections } from "@/lib/business-report";
import { reportExportPeriod } from "@/lib/report-period";
import { businessWorkbook } from "@/lib/report-xlsx";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const owner = await requireActiveOwner();
  if (!owner) return Response.json({ error: "Owner access required." }, { status: 403 });
  const search = new URL(request.url).searchParams;
  const filters = Object.fromEntries([...new Set(search.keys())].map(key => {
    const values = search.getAll(key);
    return [key, values.length > 1 ? values : values[0]];
  }));
  const period = reportExportPeriod(filters);
  if (!period) return Response.json({ error: "Invalid report dates." }, { status: 400 });
  const report = await loadBusinessReport(period, reportSelections(filters));
  const file = await businessWorkbook(report, period, owner.name);
  return new Response(Uint8Array.from(file), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="huhi-business-report-${period.start}-${period.end}.xlsx"`,
    "Cache-Control": "private, no-store",
  } });
}
