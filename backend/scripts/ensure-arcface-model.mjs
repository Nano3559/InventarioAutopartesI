/**
 * Descarga los modelos de reconocimiento y detección facial si no están en el servidor:
 * 1. ArcFace int8 (Apache-2.0, 63 MB): embeddings de identidad (512 dims)
 * 2. SCRFD-2.5G bnkps (Apache-2.0, ~3.3 MB): detector de rostros con 5 landmarks,
 *    que es lo que permite **alinear** la cara antes de ArcFace.
 *
 * Corre como `prestart:prod` antes del arranque del servicio en Render.
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ES_PRODUCCION = process.env.NODE_ENV === 'production';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const MODELOS = [
  {
    nombre: 'arcfaceresnet100-11-int8.onnx',
    url: 'https://huggingface.co/onnxmodelzoo/arcfaceresnet100-11-int8/resolve/main/arcfaceresnet100-11-int8.onnx',
    envVar: 'ARCFACE_MODEL',
    minSize: 55 * 1024 * 1024,
    maxSize: 72 * 1024 * 1024,
    etiqueta: 'arcface',
    // Hash del artefacto Apache-2.0 usado en el spike (B-AUD-10).
    sha256: 'c625ca68a422418c48aa84f73341337e0a92b111f327909005d1eec07c95f936',
    sha256Env: 'ARCFACE_MODEL_SHA256',
  },
  {
    nombre: 'scrfd_2.5g_bnkps.onnx',
    url: 'https://huggingface.co/RuteNL/SCRFD-face-detection-ONNX/resolve/main/2.5g_bnkps.onnx',
    envVar: 'SCRFD_MODEL',
    minSize: 3 * 1024 * 1024,
    maxSize: 6 * 1024 * 1024,
    etiqueta: 'scrfd',
    // Verificado el 01/12/2026 contra el artefacto de HuggingFace.
    sha256: '3f1ac54e769cb5fd76eda11ac3c088eed78d1f51a935a839d04d49b0e770219e',
    sha256Env: 'SCRFD_MODEL_SHA256',
  },
];

function hashEsperado(m) {
  const desdeEnv = process.env[m.sha256Env]?.trim().toLowerCase();
  const hash = desdeEnv || m.sha256;
  if (!hash) {
    if (ES_PRODUCCION) {
      throw new Error(
        `falta ${m.sha256Env}: en producción el modelo ${m.nombre} debe fijarse por SHA-256`,
      );
    }
    avisos(m.etiqueta, `sin SHA-256 fijo (${m.sha256Env}); solo aceptable en desarrollo`);
    return null;
  }
  if (!/^[a-f0-9]{64}$/.test(hash)) {
    throw new Error(`${m.sha256Env} no es un SHA-256 hexadecimal de 64 caracteres`);
  }
  return hash;
}

function sha256Archivo(ruta) {
  const hash = createHash('sha256');
  hash.update(readFileSync(ruta));
  return hash.digest('hex');
}

function verificarHash(m, ruta) {
  const esperado = hashEsperado(m);
  if (!esperado) return;
  const real = sha256Archivo(ruta);
  if (real !== esperado) {
    throw new Error(
      `SHA-256 no coincide para ${m.nombre}: esperado ${esperado}, obtenido ${real}`,
    );
  }
}

const avisos = (tag, mensaje) => console.warn(`[${tag}] ${mensaje}`);

function destino(m) {
  const desdeEnv = process.env[m.envVar]?.trim();
  if (desdeEnv) return resolve(desdeEnv);
  return join(RAIZ, 'models', m.nombre);
}

function yaEsta(m, ruta) {
  if (!existsSync(ruta)) return false;
  const { size } = statSync(ruta);
  if (size < m.minSize) {
    avisos(m.etiqueta, `"${ruta}" pesa ${size} bytes: descarga incompleta, se vuelve a bajar`);
    return false;
  }
  if (size > m.maxSize) {
    avisos(m.etiqueta, `"${ruta}" pesa ${size} bytes y no coincide con el rango esperado`);
    return false;
  }
  try {
    verificarHash(m, ruta);
  } catch (err) {
    avisos(m.etiqueta, err.message);
    return false;
  }
  return true;
}

async function descargar(m, ruta) {
  mkdirSync(dirname(ruta), { recursive: true });
  const temporal = `${ruta}.descargando`;
  const respuesta = await fetch(m.url, { redirect: 'follow' });
  if (!respuesta.ok || !respuesta.body) {
    throw new Error(`HTTP ${respuesta.status} al bajar el modelo`);
  }
  await pipeline(Readable.fromWeb(respuesta.body), createWriteStream(temporal));
  const { size } = statSync(temporal);
  if (size < m.minSize) {
    throw new Error(`descarga incompleta: ${size} bytes`);
  }
  // Verificar ANTES de mover: un artefacto cambiado no debe quedar en models/.
  verificarHash(m, temporal);
  renameSync(temporal, ruta);
  console.log(
    `[${m.etiqueta}] modelo descargado en ${ruta} (${(size / 1024 / 1024).toFixed(1)} MB)`,
  );
}

for (const m of MODELOS) {
  const ruta = destino(m);
  if (yaEsta(m, ruta)) {
    console.log(`[${m.etiqueta}] modelo ya presente en ${ruta}`);
  } else {
    try {
      await descargar(m, ruta);
    } catch (err) {
      avisos(
        m.etiqueta,
        `no se pudo descargar el modelo (${err.message}). El reconocimiento facial no estará disponible hasta instalar ambos modelos; no hay modo alternativo sin alineación.`,
      );
      // En producción el arranque debe fallar, no servir un modelo no verificado.
      if (ES_PRODUCCION) throw err;
    }
  }
}