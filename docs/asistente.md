# Asistente

Chat flotante para buscar, crear, editar y borrar eventos conversando. Lo ven solo las personas habilitadas en `/admin`.

## Cómo está armado

- `apps/api/src/agent`: loop con Claude Sonnet 5.6 (`claude-sonnet-5-6`), herramientas, consumo y borrados.
- `apps/web/src/components/agent`: chat flotante. En el celular sale desde abajo.
- El MCP no depende de este código. El asistente reusa sus altas y lecturas (`executeMcpTool`), y `mcp-contract.test.ts` cuida que sus herramientas no cambien.

## Herramientas

| Herramienta | Qué hace |
|-------------|----------|
| `search_events` | Búsqueda de la app, con la sesión de la persona |
| `list_my_events` | Eventos propios, con borradores y privados |
| `get_event` | Detalle de un evento visible |
| `create_event` | Crea y publica con la visibilidad por defecto del perfil. Si hay uno parecido, pregunta |
| `update_event` | Edita uno propio. En una serie pide alcance: esa fecha, esa y las siguientes, o todas |
| `delete_event` | Propone borrar. Se ejecuta cuando la persona toca el botón |

## Borrar

Si nadie más guardó el plan, va, lo difundió ni lo tiene en un grupo, el evento se borra. Si hay alguien, se cancela para que se entere. Sacar una fecha de una serie, o esa y las siguientes, siempre cancela esas fechas. La decisión se vuelve a tomar al confirmar. El pedido vence a las 24 horas.

## Costos

Cada llamada queda en `agent_usage` con sus tokens y su costo en microdólares. El tope mensual (US$ 5 al habilitar) se controla antes de empezar y entre pasos; el último paso puede pasarlo por centavos. El mes se cuenta en hora de Buenos Aires. Si cambian los precios de Claude, se actualizan en `agent/usage.ts`.

Hay 60 mensajes por hora por persona, y crear cuenta para el límite de 20 eventos por día.

Si Claude rechaza un pedido por seguridad, la API lo reintenta con otro modelo de Anthropic (`fallbacks: "default"`).
