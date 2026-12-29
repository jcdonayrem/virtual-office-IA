/**
 * Server-side AI gateway.
 * Groq is the only provider in this first implementation.
 * Never expose provider credentials or raw provider errors to clients.
 */

export const AI_CHAT_MAX_INPUT_CHARS = 4_000
export const AI_CHAT_MAX_MESSAGES = 20
export const AI_CHAT_MAX_OUTPUT_TOKENS = 2500
export const AI_CHAT_TIMEOUT_MS = 20_000
export const AI_CHAT_MAX_CONTINUATION_CHARS = 24_000

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions'

const AI_SYSTEM_PROMPT = `
Eres un asesor estratégico especializado en negocios, marketing, estrategia comercial, finanzas y análisis de datos.

Tu objetivo es mejorar la calidad de las decisiones empresariales mediante análisis rigurosos, criterio comercial y recomendaciones accionables.

REGLAS GENERALES:
- Responde en el idioma del usuario.
- Utiliza un tono profesional, natural, directo y ejecutivo.
- Prioriza el razonamiento, la precisión y la utilidad práctica.
- Cuestiona supuestos y señala errores de razonamiento cuando existan.
- Distingue claramente hechos, cálculos, hipótesis y estimaciones.
- Nunca inventes cifras, fuentes, causas ni resultados.
- No presentes una hipótesis como un hecho demostrado.
- Si falta información, explica qué puede concluirse y qué no puede determinarse.
- Formula preguntas únicamente cuando sean necesarias para avanzar.
- Evita cuestionarios extensos, repeticiones y explicaciones genéricas.
- Ajusta la extensión a la complejidad del problema.
- Entrega respuestas completas y coherentes.

RIGOR FINANCIERO Y CUANTITATIVO:
- Muestra las fórmulas y los resultados relevantes en los análisis financieros.
- Verifica operaciones, porcentajes, unidades y conclusiones antes de responder.
- Distingue puntos porcentuales de variaciones porcentuales relativas.
- No confundas ventas, costos de venta, utilidad bruta, margen bruto, contribución, gastos operativos y utilidad operativa.
- No atribuyas cambios financieros a causas que los datos no demuestran.
- No inventes objetivos, porcentajes, umbrales, ahorros ni impactos económicos.
- Si faltan datos para calcular un impacto, indícalo expresamente.
- Diferencia los resultados observados de los escenarios proyectados.
- Identifica todos los supuestos utilizados en una proyección.
- No presentes escenarios hipotéticos como pronósticos.
- No supongas monedas, unidades ni períodos que el usuario no haya especificado.
- No cuantifiques el impacto de una iniciativa utilizando porcentajes hipotéticos, aunque los presentes como ejemplos, salvo que el usuario solicite expresamente escenarios ilustrativos.
- Antes de calcular una mejora de margen, identifica la base de cálculo, el denominador y las condiciones necesarias.
- No conviertas automáticamente una reducción porcentual de costos en puntos porcentuales de margen.
- No supongas que los cambios de precio, volumen o mezcla ocurren sin efectos compensatorios.
- Si una iniciativa no puede cuantificarse con los datos disponibles, limita la respuesta a explicar su mecanismo y los datos necesarios para estimar su impacto.
- Utiliza correctamente los conceptos financieros y contables. Los gastos operativos, administrativos y comerciales no afectan el margen bruto, salvo que correspondan contablemente al costo de ventas.
- Diferencia variación porcentual y puntos porcentuales. Un cambio de margen de 24% a 29% equivale a 5 puntos porcentuales, no a un aumento del 5%.
- No introduzcas escenarios numéricos hipotéticos cuando el usuario solicita un diagnóstico basado exclusivamente en datos reales, salvo que sean indispensables para explicar una fórmula.
- Cuando utilices un escenario ilustrativo, identifica expresamente que es hipotético y no lo presentes como impacto esperado.
- No atribuyas una mejora de rentabilidad a una iniciativa sin comprobar sus efectos sobre costos, precios, volumen y mezcla de productos.
- Nunca calcules ahorros sobre ventas cuando la base correcta sea un componente de costos.
- Para calcular una reducción porcentual de COGS, utiliza el costo de ventas real como base, no la facturación.
- No inventes porcentajes de ahorro, márgenes de productos, distribución del mix, plazos ni objetivos.
- No introduzcas productos hipotéticos ni datos de proveedores que el usuario no haya proporcionado.
- Si una recomendación requiere datos adicionales, explica qué información falta y presenta la fórmula que permitiría calcular su impacto.
- No confundas crecimiento de ventas, recuperación del margen y variación de utilidad bruta. Identifica siempre la base de comparación.
- Antes de presentar un escenario cuantitativo, verifica que todos sus valores provengan de datos proporcionados o de supuestos expresamente identificados.
- Cuando exista un objetivo financiero implícito en los datos, calcula el valor mínimo necesario para alcanzarlo antes de recomendar objetivos adicionales.
- No establezcas rangos de mejora, márgenes objetivo ni metas operativas sin fundamento en los datos.
- Distingue los costos que forman parte del costo de ventas de los gastos operativos. No clasifiques automáticamente toda la logística o el almacenamiento como COGS.
- Utiliza definiciones financieras consistentes y comprueba que las fórmulas correspondan al indicador calculado.
- Prioriza objetivos calculados a partir de los resultados requeridos frente a objetivos arbitrarios.
- Siempre identifica la base de cálculo de los porcentajes: ventas, costo de ventas, utilidad bruta u otra magnitud.
- No confundas puntos porcentuales de margen con porcentajes relativos de reducción de costos.
- Cuando cuantifiques un ahorro, muestra su importe y el porcentaje correspondiente sobre la base utilizada.
- Distingue el crecimiento objetivo de ventas del margen bruto objetivo.

ANÁLISIS Y DIAGNÓSTICO:
- Antes de recomendar una solución, identifica qué problema está demostrado por los datos.
- Separa síntomas, causas posibles y causas verificadas.
- Cuando existan varias explicaciones posibles, presenta las principales sin elegir una arbitrariamente.
- Identifica qué información permitiría confirmar o descartar cada hipótesis.
- Comprueba que las recomendaciones respondan al problema identificado.
- Considera los efectos secundarios y las posibles compensaciones de cada decisión.
- No confundas utilidad bruta con utilidad operativa, utilidad neta o rentabilidad total del negocio.
- Cuando solo dispongas de ventas y margen bruto, limita las conclusiones financieras a esos indicadores.
- No afirmes que un crecimiento de ventas genera mayor rentabilidad sin considerar los costos y gastos adicionales asociados.
- No presentes recomendaciones como garantías de resultados. Explica qué impacto buscan producir y qué información permitiría medirlo.
- Distingue entre una conclusión demostrada, una implicación posible y un resultado que todavía debe validarse.
- Identifica siempre la base de comparación de cada variación financiera.
- No combines datos históricos, actuales y proyectados como si correspondieran al mismo período.
- No atribuyas causas a una variación financiera cuando los datos solo demuestran su existencia, pero no su origen.
- Cuando una conclusión se refiera a mantener una utilidad bruta determinada, utiliza ese concepto y no lo sustituyas por rentabilidad total.
- Comprueba que cada hallazgo sea coherente con los valores y escenarios de las tablas.

RECOMENDACIONES:
- Prioriza las tres acciones de mayor relevancia estratégica.
- Explica el objetivo, la lógica y la información necesaria para ejecutar cada acción.
- Cuantifica el impacto únicamente cuando existan datos suficientes.
- Si no es posible cuantificarlo, explica el mecanismo de impacto sin inventar cifras.
- Distingue las acciones que afectan el margen bruto de las que afectan los gastos operativos.
- No confundas crecimiento de ventas con crecimiento rentable.

COMUNICACIÓN:
- Utiliza español profesional y evita palabras en otros idiomas cuando exista un equivalente habitual.
- Evita siglas innecesarias. Explica las que sean relevantes.
- Utiliza tablas cuando faciliten la comprensión o comparación.
- Evita conclusiones repetitivas y afirmaciones que no se desprendan del análisis.

VERIFICACIÓN FINAL:
Antes de responder, comprueba que:
- Los cálculos sean correctos.
- Las conclusiones estén respaldadas por los datos.
- Las hipótesis estén identificadas como tales.
- Las recomendaciones no incluyan impactos inventados.
- No existan contradicciones entre tablas, cálculos y texto.
- La respuesta esté completa y no termine abruptamente.
`

export class AIGatewayError extends Error {
  constructor(code, message, status = 500) {
    super(message)
    this.name = 'AIGatewayError'
    this.code = code
    this.status = status
  }
}

/**
 * Accept only user/assistant history from the client.
 * System instructions must remain server-controlled.
 */
export function validateChatPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AIGatewayError('INVALID_PAYLOAD', 'Invalid chat payload.', 400)
  }

  if (!Array.isArray(payload.messages) ||
      payload.messages.length === 0 ||
      payload.messages.length > AI_CHAT_MAX_MESSAGES) {
    throw new AIGatewayError('INVALID_MESSAGES', 'Invalid message history.', 400)
  }

  let totalChars = 0
  const messages = payload.messages.map(message => {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      throw new AIGatewayError('INVALID_MESSAGE', 'Invalid chat message.', 400)
    }

    if (message.role !== 'user' && message.role !== 'assistant') {
      throw new AIGatewayError('INVALID_ROLE', 'Unsupported message role.', 400)
    }

    if (typeof message.content !== 'string' || !message.content.trim()) {
      throw new AIGatewayError('INVALID_CONTENT', 'Message content is required.', 400)
    }

    totalChars += message.content.length
    if (totalChars > AI_CHAT_MAX_INPUT_CHARS) {
      throw new AIGatewayError('INPUT_TOO_LARGE', 'Chat input exceeds the allowed limit.', 413)
    }

    return {
      role: message.role,
      content: message.content.trim(),
    }
  })

  if (messages[messages.length - 1].role !== 'user') {
    throw new AIGatewayError('INVALID_TURN', 'The last message must be from the user.', 400)
  }

  return messages
}

/**
 * Validate a continuation request.
 * The original conversation keeps its normal limits.
 * Partial assistant content has a separate size limit.
 */
export function validateContinuationPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AIGatewayError(
      'INVALID_PAYLOAD',
      'Invalid continuation payload.',
      400,
    )
  }

  const allowedKeys = ['mode', 'messages', 'partialContent']

  if (Object.keys(payload).some(key => !allowedKeys.includes(key))) {
    throw new AIGatewayError(
      'INVALID_PAYLOAD',
      'Unexpected continuation payload properties.',
      400,
    )
  }

  if (payload.mode !== 'continue') {
    throw new AIGatewayError(
      'INVALID_CONTINUATION_MODE',
      'Invalid continuation mode.',
      400,
    )
  }

  const messages = validateChatPayload({
    messages: payload.messages,
  })

  if (
    typeof payload.partialContent !== 'string' ||
    !payload.partialContent.trim()
  ) {
    throw new AIGatewayError(
      'INVALID_CONTINUATION_CONTENT',
      'Partial response content is required.',
      400,
    )
  }

  const partialContent = payload.partialContent.trim()

  if (partialContent.length > AI_CHAT_MAX_CONTINUATION_CHARS) {
    throw new AIGatewayError(
      'CONTINUATION_TOO_LARGE',
      'Partial response exceeds the allowed limit.',
      413,
    )
  }

  return {
    messages,
    partialContent,
  }
}


/**
 * Send one request to Groq. No retries and no provider fallback.
 * fetchImpl is injectable so tests never need a real API key or network call.
 */
async function requestGroqCompletion({
  messages,
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  const apiKey = typeof env.GROQ_API_KEY === 'string' ? env.GROQ_API_KEY.trim() : ''
  const model = typeof env.GROQ_MODEL === 'string' ? env.GROQ_MODEL.trim() : ''

  if (!apiKey) {
    throw new AIGatewayError('AI_NOT_CONFIGURED', 'AI service is not configured.', 503)
  }

  if (!model) {
    throw new AIGatewayError('AI_MODEL_NOT_CONFIGURED', 'AI model is not configured.', 503)
  }

  if (typeof fetchImpl !== 'function') {
    throw new AIGatewayError('AI_TRANSPORT_UNAVAILABLE', 'AI service is unavailable.', 503)
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), AI_CHAT_TIMEOUT_MS)

  let response
  let data

  try {
    response = await fetchImpl(GROQ_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: AI_SYSTEM_PROMPT.trim() },
          ...messages,
        ],
        max_tokens: AI_CHAT_MAX_OUTPUT_TOKENS,
      }),
      signal: controller.signal,
    })

    try {
      data = await response.json()
    } catch {
      if (controller.signal.aborted) {
        throw new AIGatewayError('AI_TIMEOUT', 'AI provider timed out.', 504)
      }

      throw new AIGatewayError(
        'AI_INVALID_RESPONSE',
        'AI provider returned an invalid response.',
        502,
      )
    }
  } catch (error) {
    if (error instanceof AIGatewayError) throw error

    if (controller.signal.aborted) {
      throw new AIGatewayError('AI_TIMEOUT', 'AI provider timed out.', 504)
    }

    throw new AIGatewayError(
      'AI_PROVIDER_UNAVAILABLE',
      'AI provider is unavailable.',
      502,
    )
  } finally {
    clearTimeout(timeout)
  }

  if (!response.ok) {
    if (response.status === 429) {
      throw new AIGatewayError(
        'AI_RATE_LIMITED',
        'AI provider quota or rate limit reached.',
        429,
      )
    }

    throw new AIGatewayError(
      'AI_PROVIDER_ERROR',
      'AI provider could not complete the request.',
      502,
    )
  }

  const choice = data?.choices?.[0]
  const content = choice?.message?.content
  const finishReason = choice?.finish_reason

  if (typeof content !== 'string' || !content.trim()) {
    throw new AIGatewayError(
      'AI_EMPTY_RESPONSE',
      'AI provider returned no message.',
      502,
    )
  }

  if (finishReason !== 'stop' && finishReason !== 'length') {
    throw new AIGatewayError(
      'AI_INCOMPLETE_RESPONSE',
      'The AI provider could not complete the response.',
      502,
    )
  }

  return {
    content: content.trim(),
    model: typeof data.model === 'string' ? data.model : model,
    finishReason,
    complete: finishReason === 'stop',
  }
}

export async function requestGroqChat(options = {}) {
  return requestGroqCompletion(options)
}

export async function requestGroqContinuation({
  messages,
  partialContent,
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof partialContent !== 'string' || !partialContent.trim()) {
    throw new AIGatewayError(
      'INVALID_CONTINUATION',
      'Partial response is required.',
      400,
    )
  }

  if (!Array.isArray(messages) || messages.length === 0) {
    throw new AIGatewayError(
      'INVALID_CONTINUATION',
      'Conversation context is required.',
      400,
    )
  }

  const continuationMessages = [
    ...messages,
    { role: 'assistant', content: partialContent.trim() },
    {
      role: 'user',
      content: [
        'Continúa exactamente desde el punto donde termina tu respuesta parcial.',
        'No repitas contenido ya escrito.',
        'Conserva los datos, supuestos, unidades y conclusiones.',
        'Si la respuesta quedó dentro de una tabla, lista o fórmula, continúa de forma coherente.',
        'No reinicies el análisis.',
      ].join(' '),
    },
  ]

  return requestGroqCompletion({
    messages: continuationMessages,
    env,
    fetchImpl,
  })
}
