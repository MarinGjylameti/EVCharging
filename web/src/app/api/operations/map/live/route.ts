import { backend } from "@/lib/backend";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const response = await backend("/admin/map/stations");
    if (response.status === 401 || response.status === 403) {
      return Response.json({ code: "session_required" }, { status: 401 });
    }
    if (!response.ok) return Response.json({ code: "service_unavailable" }, { status: 503 });
    return Response.json({ stations: await response.json(), history: [] }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ code: "service_unavailable" }, { status: 503 });
  }
}
