// Direcciones estándar que leen los agentes para saber cómo pedir permiso a PageBloom.
import { wellKnown } from "../lib/mcp.mjs";
export default async (req) => wellKnown(req);
export const config = { path: "/.well-known/*" };
