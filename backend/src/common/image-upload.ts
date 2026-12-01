import { memoryStorage } from 'multer';
import sharp from 'sharp';

/**
 * Configuración de `FileInterceptor` / `FilesInterceptor` para subidas de imagen.
 * Se comparte entre módulos (productos, registro facial) para no duplicar el filtro
 * ni los límites: el archivo se procesa en memoria y se sube a Supabase.
 */
export function multerImagenes(opts?: {
  maxFiles?: number;
  maxBytes?: number;
}) {
  return {
    storage: memoryStorage(),
    limits: {
      fileSize: opts?.maxBytes ?? 10 * 1024 * 1024,
      ...(opts?.maxFiles ? { files: opts.maxFiles } : {}),
    },
    fileFilter: imageFileFilter,
  };
}

export const imageFileFilter = (
  _req: Express.Request,
  file: Express.Multer.File,
  cb: (error: Error | null, acceptFile: boolean) => void,
) => {
  if (!file.mimetype?.startsWith('image/')) {
    cb(new Error('Solo se permiten archivos de imagen'), false);
  } else {
    cb(null, true);
  }
};

/**
 * No confiar solo en `mimetype`/extensión: decodifica la imagen real.
 * Un archivo corrupto o disfrazado hace fallar `sharp.metadata()` (B-AUD-09).
 */
export async function verificarImagenReal(
  file: Express.Multer.File,
  maxAncho = 12000,
  maxAlto = 12000,
): Promise<{ ancho: number; alto: number }> {
  const meta = await sharp(file.buffer, {
    limitInputPixels: maxAncho * maxAlto,
  }).metadata();
  if (!meta.width || !meta.height || !meta.format) {
    throw new Error('El archivo no es una imagen válida');
  }
  return { ancho: meta.width, alto: meta.height };
}

/** Subida de Excel: límite y tipo, sin depender del nombre del archivo. */
export function multerExcel(maxBytes = 5 * 1024 * 1024) {
  return {
    storage: memoryStorage(),
    limits: { fileSize: maxBytes },
    fileFilter: (
      _req: Express.Request,
      file: Express.Multer.File,
      cb: (error: Error | null, acceptFile: boolean) => void,
    ) => {
      const nombre = (file.originalname || '').toLowerCase();
      const mime = file.mimetype || '';
      const okMime =
        mime ===
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        mime === 'application/vnd.ms-excel' ||
        mime === 'application/octet-stream';
      if (!okMime || !nombre.endsWith('.xlsx')) {
        cb(new Error('Solo se permiten archivos .xlsx'), false);
      } else {
        cb(null, true);
      }
    },
  };
}

/**
 * `.xlsx` es un ZIP: debe empezar con "PK\x03\x04". Evita que un ejecutable
 * renombrado llegue al parser de `xlsx` (AUD3-SEG-021).
 */
export function verificarExcelReal(file: Express.Multer.File): void {
  const firma = file.buffer?.subarray(0, 4);
  if (
    !firma ||
    firma[0] !== 0x50 ||
    firma[1] !== 0x4b ||
    firma[2] !== 0x03 ||
    firma[3] !== 0x04
  ) {
    throw new Error('El archivo no es un Excel .xlsx válido');
  }
}
