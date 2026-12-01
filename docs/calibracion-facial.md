# Calibración facial y licencias de modelos

Documento de referencia para **B-AUD-04** (FAR/FRR) y **B-AUD-10** (cadena de suministro de modelos) de `auditoria-seguridad.md`.

## 1. Umbral de reconocimiento facial

`UMBRAL_CONFIANZA_FACIAL` (por defecto `0.8`) se interpreta como **similitud coseno** entre embeddings ArcFace de 512 dimensiones. No es una probabilidad: el valor se elige por política del negocio y debe respaldarse con mediciones propias.

| Métrica | Definición | Qué mide |
| --- | --- | --- |
| FAR (False Acceptance Rate) | impostor aceptado / intentos de impostor | riesgo de que otra persona pase como un empleado |
| FRR (False Rejection Rate) | empleado rechazado / intentos legítimos | fricción del kiosco |

### Procedimiento mínimo

1. Reunir al menos 20 personas y 10 capturas por persona en condiciones reales del kiosco (luz de tienda, tablet en horizontal).
2. Separar **registro** y **evaluación**: las capturas de prueba nunca deben ser las mismas del registro.
3. Calcular pares genuinos (misma persona) e impostores (personas distintas).
4. Graficar FAR y FRR para umbrales 0.5–0.95 y elegir el punto de operación.
5. Persistir la tabla y la fecha en este documento o en el acta del hito.

Mientras no exista esa medición, `0.8` es una **exigencia del negocio**, no una garantía criptográfica. El valor se configura en el entorno (`UMBRAL_CONFIANZA_FACIAL`) y se consulta con `GET /api/face/status`.

### Expectativa observada

- Rostros **alineados** con SCRFD: misma persona ≈ 0.28–0.45 (coseno), por lo que `0.8` es muy estricto y puede elevar el FRR.
- Si personal registrado aparece como "usuario desconocido" en buena luz, bajar el umbral **en el entorno** (Render), no en el código.

## 2. Licencias y procedencia de modelos

| Artefacto | Origen | Licencia | Uso |
| --- | --- | --- | --- |
| `arcfaceresnet100-11-int8.onnx` | `onnxmodelzoo/arcfaceresnet100-11-int8` | Apache-2.0 | embeddings faciales |
| `scrfd_2.5g_bnkps.onnx` | `RuteNL/SCRFD-face-detection-ONNX` | Apache-2.0 | detección + 5 landmarks para alinear |
| `yolo11n-cls` (ai-service) | Ultralytics | AGPL-3.0 | clasificación de autopartes (servicio separado) |

- Los modelos faciales **no** se versionan en Git. Se descargan con `backend/scripts/ensure-arcface-model.mjs` antes de `start:prod`.
- El script verifica tamaño y **SHA-256**; en producción falla si el hash no está fijado (`ARCFACE_MODEL_SHA256`, `SCRFD_MODEL_SHA256`) o no coincide. El hash de ArcFace está embebido; SCRFD debe fijarse por entorno tras validar el artefacto.
- Cualquier actualización de modelo exige revisar licencia, hash y repetir la calibración FAR/FRR.

## 3. Dataset de autopartes y cambio de dominio

`ai-service` usa el dataset obligatorio `gpiosenka/car-parts-40-classes`. Sus imágenes son de catálogo/web, no fotos de celular en una tienda boliviana. Eso produce **domain shift**: el modelo puede fallar con fondos, iluminación y ángulos reales.

- El resultado de `/predict` es una **sugerencia**, no una decisión de inventario.
- No se debe usar para conteo automático ni para precios.
- Si se reportan fallos sistemáticos, la solución es recolectar imágenes propias y reentrenar, no bajar el umbral a ciegas.
- El servicio Python es interno, exige `AUTOPARTS_API_KEY` en Render, limita tamaño y concurrencia; el backend aplica cuota por usuario (30/min, 300/día) en `/api/part-recognition/predict`.
