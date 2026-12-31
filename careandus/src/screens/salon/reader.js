// Reads a QR code from the camera. Phones that can do it themselves (Android) do; the others (iPhone) get a small
// reader that loads only on the scan screen. Pictures stay in memory and are never stored.
let own = null;

async function nativeReader() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes('qr_code')) return null;
    const d = new window.BarcodeDetector({ formats: ['qr_code'] });
    return async (video) => (await d.detect(video))[0]?.rawValue || null;
  } catch {
    return null;
  }
}

async function jsReader() {
  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const s = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * s);
    canvas.height = Math.round(video.videoHeight * s);
    if (!canvas.width || !canvas.height) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
}

export async function codeReader() {
  own ||= (await nativeReader()) || (await jsReader());
  return own;
}
