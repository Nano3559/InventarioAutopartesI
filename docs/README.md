# Documentación técnica — AutoParts Pro

Centro de documentación del sistema de inventario y ventas para las 7 importadoras
de autopartes. Todo lo que un desarrollador (o el asistente de código) necesita para
entender, correr, mantener y desplegar el proyecto.

## Índice

| Documento | Contenido | Cuándo consultarlo |
| :--- | :--- | :--- |
| [Git Convention](git-convention.md) | Ramas, mensajes de commit (Conventional Commits), flujo de PR y definición de "terminado" | Antes de crear una rama, commitear o mergear |
| [Stack Tecnológico](stack-tecnologico.md) | Versiones exactas, dependencias clave y justificación de cada tecnología | Antes de agregar una dependencia nueva |
| [Arquitectura](arquitectura.md) | Diagramas, entidades, módulos NestJS, RBAC, flujos críticos y reconocimiento facial (ArcFace + SCRFD in-process) | Al tocar backend o referirse a modelos de datos |
| [Variables de Entorno](entornos.md) | `.env` por subproyecto: variables, defaults y cómo cargarlas | Al configurar un entorno local o de producción |
| [Despliegue](despliegue.md) | Publicación en Vercel, Render y EAS para la app móvil | En tareas de release/deploy |
| [API Reference](api.md) | Endpoints REST del backend con prefijo, método y ruta | Al consumir la API desde web o móvil |
| [Modelo predictivo de viabilidad](../notebooks/README.md) | Entrenamiento local, exportación ONNX, evaluación y verificación real del catálogo | Al generar o conectar el modelo de viabilidad |
| [Configuración del modelo de predicción](configuracion-modelo-prediccion.md) | Variables, hiperparámetros Random Forest, preprocesamiento, contrato ONNX, métricas y reglas comerciales | Al explicar, reproducir o mantener la IA de viabilidad |
| [Errores y soluciones de la IA de viabilidad](errores.md) | Errores de coherencia y rentabilidad, correcciones verificadas y prompts disponibles | Al revisar las correcciones solicitadas para la predicción comercial |
| [Auditoría de Seguridad](auditoria-seguridad.md) | Vulnerabilidades (CVSS/OWASP), hallazgos críticos (fuga de credenciales, precios, JWT) y plan de mitigación | Al revisar la seguridad del sistema y preparar hardening |
| [Auditoría de Funcionamiento y Limpieza](auditoria-funcionamiento-y-limpieza.md) | Inventario priorizado de archivos basura, código muerto, coherencia entre módulos y plan de depuración | Al limpiar el repositorio y auditar la lógica de negocio |
| [Matriz QA de Seguridad Web](qa-seguridad-web.md) | Verificación integrada de rutas por rol, 401/403, sede activa, impresión segura, CSP y controles financieros | Al validar el cierre de M-AUD-03 y M-AUD-07 |
| [E2E Asistencia](e2e-asistencia.md) | Protocolo R5: registro facial, escáner y marcaje en dispositivo físico + tabla de scores | Al probar el flujo facial en el celular |
| [Demo Web](demo-web.md) | Guía de demostración M8: códigos de barras, personal, historial y dashboard | Al realizar la demostración web del Hito 3 |

## Documentos de negocio (raíz)

- [Estado del modelo de reconocimiento de autopartes](../Estado%20del%20modelo%20de%20reconocimiento%20de%20autopartes.md) — avance por fases, métricas verificadas, funcionalidad y pendientes de conexión en nube al 13/10/2026.
- [Reconocimiento inteligente de autopartes](../ai-service/README.md) — instalación Windows, dataset real, entrenamiento YOLO11n-cls, API interna, integración web y rol cliente.
- [Estado de verificación de reconocimiento](../ai-service/VERIFICATION.md) — pruebas ejecutadas y estado real de pesos/métricas.

- [requerimientos.md](../requerimientos.md) — ejercicio completo del cliente: roles, módulos, flujos y criterio principal.
- [Plan Hito 3.md](../Plan%20Hito%203.md) — plan día a día del Hito 3 (códigos de barras + asistencia facial), códigos de tarea (B/M/R) y fases.

## Reglas de mantenimiento

1. **Un solo dueño por tema**: el README describe el "qué"; `docs/` describe el "cómo".
2. Al cambiar una ruta/endpoint, actualizar `api.md` en el mismo commit.
3. Al agregar una dependencia, actualizar `stack-tecnologico.md`.
4. Las convenciones de Git cambian solo por consenso del equipo y se reflejan en `git-convention.md`.
