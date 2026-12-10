import { ContenedorChat } from "@/components/ia/contenedor-chat";
import { exigirRol } from "@/lib/guard";

export const dynamic = "force-dynamic";

export default async function AsistentePage() {
  await exigirRol(["SUPER_ADMIN", "ADMIN"]);
  return <ContenedorChat conversacionesIniciales={[]} />;
}
