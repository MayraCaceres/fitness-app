// Estima las calorías de una foto de comida con Claude (visión).
// Necesita la variable de entorno ANTHROPIC_API_KEY en Vercel.
import Anthropic from "@anthropic-ai/sdk";

const MAX_B64 = 1_500_000; // ~1,1 MB de imagen; la app ya la reduce antes de enviarla
const TIPOS = ["image/jpeg", "image/png", "image/webp"];

const ESQUEMA = {
  type: "object",
  properties: {
    es_comida: { type: "boolean" },
    plato: { type: "string" },
    alimentos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          nombre: { type: "string" },
          porcion: { type: "string" },
          kcal: { type: "integer" },
        },
        required: ["nombre", "porcion", "kcal"],
        additionalProperties: false,
      },
    },
    total_kcal: { type: "integer" },
    proteina_g: { type: "integer" },
    carbohidratos_g: { type: "integer" },
    grasa_g: { type: "integer" },
    confianza: { type: "string", enum: ["alta", "media", "baja"] },
    nota: { type: "string" },
  },
  required: ["es_comida", "plato", "alimentos", "total_kcal", "proteina_g", "carbohidratos_g", "grasa_g", "confianza", "nota"],
  additionalProperties: false,
};

const INSTRUCCIONES = `Eres nutricionista. Mira la foto y estima las calorías de la comida que se ve.
- Identifica cada alimento, estima la porción visible (en gramos, unidades o tazas) y sus kcal.
- Usa porciones y preparaciones comunes en Perú y Latinoamérica cuando aplique.
- total_kcal es la suma de los alimentos. Incluye proteína, carbohidratos y grasa aproximados en gramos.
- confianza: "alta" si la porción se distingue bien, "baja" si hay salsas, frituras ocultas o la foto es poco clara.
- nota: una frase corta en español con un consejo o aclaración (por ejemplo, qué ingrediente puede cambiar mucho el total).
- Si la foto no muestra comida, es_comida = false, alimentos vacío y totales en 0.
Responde todo en español.`;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "metodo" });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(503).json({ error: "sin_clave" });
  }
  const { imagen, tipo, comentario } = req.body || {};
  if (typeof imagen !== "string" || !imagen || imagen.length > MAX_B64 || !TIPOS.includes(tipo)) {
    return res.status(400).json({ error: "imagen" });
  }
  const extra = typeof comentario === "string" && comentario.trim()
    ? `\nLa persona agrega: "${comentario.trim().slice(0, 200)}"` : "";

  const client = new Anthropic();
  try {
    const r = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
      system: INSTRUCCIONES,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: tipo, data: imagen } },
          { type: "text", text: "¿Cuántas calorías tiene esta comida?" + extra },
        ],
      }],
    });
    if (r.stop_reason === "refusal") return res.status(422).json({ error: "rechazo" });
    const txt = r.content.filter(b => b.type === "text").map(b => b.text).join("");
    let datos;
    try { datos = JSON.parse(txt); } catch { return res.status(502).json({ error: "respuesta" }); }
    return res.status(200).json(datos);
  } catch (e) {
    const st = e && e.status;
    console.error("calorias", st, e && e.message);
    if (st === 429) return res.status(429).json({ error: "ocupado" });
    if (st === 401 || st === 403) return res.status(503).json({ error: "clave_invalida" });
    return res.status(502).json({ error: "servicio" });
  }
}
