import { Injectable } from '@angular/core';

/** Lit le contenu d'une image de la caméra, ou null s'il n'y a pas de QR code. */
type Decode = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => Promise<string | null>;

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
interface BarcodeDetectorClass {
  new (opts: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?(): Promise<string[]>;
}

/** Détecteur du navigateur s'il lit les QR codes ; sinon jsQR, chargé seulement à ce moment-là. */
async function qrDecoder(): Promise<Decode> {
  const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector;
  const formats: string[] = (await Detector?.getSupportedFormats?.().catch(() => [] as string[])) ?? [];
  if (Detector && formats.includes('qr_code')) {
    const d = new Detector({ formats: ['qr_code'] });
    return async (canvas) => (await d.detect(canvas))[0]?.rawValue ?? null;
  }
  const { default: jsQR } = await import('jsqr');
  return async (canvas, ctx) => {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
  };
}

/**
 * Caméra de la borne pour lire le QR code d'un rendez-vous (slide 8). Chrome sous Windows n'a pas
 * de lecteur de QR code intégré : jsQR prend le relais. Une image toutes les 250 ms, réduite à
 * 640 px de large, suffit pour un téléphone tenu devant l'écran.
 */
@Injectable({ providedIn: 'root' })
export class QrScanner {
  /**
   * Affiche la caméra dans `video` et appelle `onCode` à chaque QR code lu.
   * Renvoie la fonction qui éteint la caméra, ou null s'il n'y a pas de caméra utilisable.
   */
  async start(video: HTMLVideoElement, onCode: (text: string) => void): Promise<(() => void) | null> {
    if (!navigator.mediaDevices?.getUserMedia) return null;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch {
      return null;
    }
    const release = () => stream.getTracks().forEach((t) => t.stop());
    let decode: Decode;
    try {
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      decode = await qrDecoder();
    } catch {
      release();
      return null;
    }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let stopped = false;
    let reading = false;
    const timer = setInterval(async () => {
      if (stopped || reading || !ctx || video.readyState < 2 || !video.videoWidth) return;
      reading = true;
      try {
        const scale = Math.min(1, 640 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const text = await decode(canvas, ctx);
        if (text && !stopped) onCode(text);
      } catch {
        // Image illisible : on attend la suivante.
      } finally {
        reading = false;
      }
    }, 250);
    return () => {
      stopped = true;
      clearInterval(timer);
      release();
      video.srcObject = null;
    };
  }
}
