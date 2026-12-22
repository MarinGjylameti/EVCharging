import { redirect } from "next/navigation";
import { backend, currentUser } from "@/lib/backend";
import type { Station } from "../../../../../contracts/account";
import { DriverMap } from "@/features/driver/driver-map";

export default async function DashboardMapPage() {
  const user = await currentUser();
  if (!user) redirect("/");
  if (user.role === "DRIVER") redirect("/driver");
  const response = await backend("/admin/map/stations");
  if (response.status === 401) redirect("/");
  if (!response.ok) throw new Error("Map stations unavailable.");
  const stations = await response.json() as Station[];
  return <DriverMap stations={stations} history={[]} language={user.language} firstName={user.firstName} variant="operations"/>;
}
