// Camera barcode scanning. Safari has no built-in barcode reader, so frames are
// decoded on the phone with zxing (vendor/). No image ever leaves the device.

const OPTIONS = { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, maxNumberOfSymbols: 1 };
let zxing;

function loadZxing() {
  zxing ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/zxing-reader.js';
    s.onload = () => {
      const lib = window.ZXingWASM;
      const locateFile = (path, prefix) =>
        path.endsWith('.wasm') ? new URL('vendor/zxing_reader.wasm', document.baseURI).href : prefix + path;
      Promise.resolve(lib.prepareZXingModule({ overrides: { locateFile }, fireImmediately: true })).then(() => resolve(lib), reject);
    };
    s.onerror = () => reject(new Error('The scanner could not load.'));
    document.head.append(s);
  }).catch((e) => { zxing = undefined; throw e; });
  return zxing;
}

async function decode(image) {
  const lib = await loadZxing();
  const [hit] = await lib.readBarcodes(image, OPTIONS);
  return hit?.isValid ? hit.text : null;
}

export const decodePhoto = (file) => decode(file);

/**
 * Starts the rear camera in `video` and calls `onCode` once.
 * Returns { stop, torch }; `torch` is null when the phone does not offer it.
 */
export async function startScanner(video, onCode, onError) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('The camera needs a secure (https) address.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  const [track] = stream.getVideoTracks();
  let stopped = false;
  const stop = () => {
    stopped = true;
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };

  try {
    video.srcObject = stream;
    await video.play();
    const caps = track.getCapabilities?.() ?? {};
    // Recent iPhones cannot focus up close, so zoom in and let people hold it further away.
    if (caps.zoom?.max >= 2) await track.applyConstraints({ advanced: [{ zoom: 2 }] }).catch(() => {});

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let last = null;
    const tick = async () => {
      if (stopped) return;
      try {
        const { videoWidth: vw, videoHeight: vh } = video;
        if (vw && video.readyState >= 2) {
          // Middle of the frame, where the on-screen guide sits.
          const w = Math.round(vw * 0.9), h = Math.round(vh * 0.5);
          const k = Math.min(1, 1200 / w);
          canvas.width = Math.round(w * k);
          canvas.height = Math.round(h * k);
          ctx.drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
          const code = await decode(ctx.getImageData(0, 0, canvas.width, canvas.height));
          if (stopped) return;
          // Two matching reads in a row rule out the odd misread.
          if (code && code === last) { stop(); onCode(code); return; }
          if (code) last = code;
        }
      } catch (e) {
        if (!stopped) { stop(); onError(e); }
        return;
      }
      setTimeout(tick, 90);
    };
    tick();
    return {
      stop,
      torch: caps.torch ? (on) => track.applyConstraints({ advanced: [{ torch: on }] }) : null,
    };
  } catch (e) {
    stop();
    throw e;
  }
}
