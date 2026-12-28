import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  RefreshCw,
  SwitchCamera,
  Upload,
  X,
} from 'lucide-react';
import { extractVoucherCode, playScanChime } from '../utils/qrParser';

export interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (code: string, autoAccept: boolean) => void;
  defaultAutoAccept?: boolean;
}

type CameraStatus = 'idle' | 'starting' | 'active' | 'denied' | 'unavailable' | 'error';
type FacingMode = 'environment' | 'user';
type UploadSource = 'camera' | 'gallery' | null;

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };
type TorchConstraintSet = MediaTrackConstraintSet & { torch?: boolean };

const FRAME_DECODE_INTERVAL_MS = 75; // ~13 fps
const INVALID_SCAN_DEBOUNCE_MS = 2000;
const MAX_UPLOAD_DIMENSION = 1600;
const FALLBACK_UPLOAD_DIMENSION = 900;

function decodeCanvasWithJsQr(
  source: HTMLVideoElement | HTMLImageElement,
  canvas: HTMLCanvasElement,
  targetWidth: number,
  targetHeight: number,
): string | null {
  if (targetWidth <= 0 || targetHeight <= 0) return null;
  if (canvas.width !== targetWidth) canvas.width = targetWidth;
  if (canvas.height !== targetHeight) canvas.height = targetHeight;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  const result = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data ?? null;
}

function getCameraErrorState(err: unknown): { status: CameraStatus; message: string } {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      status: 'denied',
      message:
        'Camera permission was declined. Allow camera access in your browser, tap “Take Photo of QR Code” below, or close to enter the code manually.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      status: 'unavailable',
      message:
        'No live camera was found on this device. Tap “Take Photo of QR Code” or choose a screenshot below, or enter the code manually.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      status: 'error',
      message:
        'Your camera appears to be in use by another app. Close it and try again, take a photo of the QR code, or enter the code manually.',
    };
  }

  return {
    status: 'error',
    message:
      'We couldn’t open the live camera right now. Tap “Take Photo of QR Code” below, choose a screenshot, or close to enter the code manually.',
  };
}

function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode the selected image file.'));
    };
    img.src = objectUrl;
  });
}

function fitDimensions(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const largest = Math.max(width, height);
  if (largest <= maxSide || largest === 0) {
    return { width, height };
  }
  const scale = maxSide / largest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function QrScannerModal({
  open,
  onClose,
  onScan,
  defaultAutoAccept = true,
}: QrScannerModalProps) {
  const [autoAccept, setAutoAccept] = useState<boolean>(defaultAutoAccept);
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [cameraMessage, setCameraMessage] = useState<string>('');
  const [isInsecureHttpHint, setIsInsecureHttpHint] = useState<boolean>(false);
  const [facingMode, setFacingMode] = useState<FacingMode>('environment');
  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string>('');
  const [readingSource, setReadingSource] = useState<UploadSource>(null);
  const [matchedCode, setMatchedCode] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState<number>(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastDecodeAtRef = useRef<number>(0);
  const lastInvalidAtRef = useRef<number>(0);
  const handledRef = useRef<boolean>(false);

  const autoAcceptRef = useRef<boolean>(autoAccept);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    autoAcceptRef.current = autoAccept;
  }, [autoAccept]);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    videoTrackRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  const reportInvalidScan = useCallback((message: string, bypassDebounce = false) => {
    const now = performance.now();
    if (!bypassDebounce && now - lastInvalidAtRef.current < INVALID_SCAN_DEBOUNCE_MS) {
      return;
    }
    lastInvalidAtRef.current = now;
    playScanChime('error');
    setScanError(message);
  }, []);

  const completeValidScan = useCallback(
    (code: string) => {
      if (handledRef.current) return;
      handledRef.current = true;
      setScanError('');
      setMatchedCode(code);
      stopCamera();
      playScanChime('success');
      onScanRef.current(code, autoAcceptRef.current);
    },
    [stopCamera],
  );

  // Reset per-open UI state cleanly
  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraStatus('idle');
      setCameraMessage('');
      setIsInsecureHttpHint(false);
      setScanError('');
      setMatchedCode(null);
      setReadingSource(null);
      setFacingMode('environment');
      handledRef.current = false;
      lastInvalidAtRef.current = 0;
      lastDecodeAtRef.current = 0;
      return;
    }
    setAutoAccept(defaultAutoAccept);
    setScanError('');
    setMatchedCode(null);
    handledRef.current = false;
    lastInvalidAtRef.current = 0;
  }, [open, defaultAutoAccept, stopCamera]);

  // Escape key closes modal while open
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        stopCamera();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, stopCamera]);

  // Camera lifecycle + ~13 fps jsQR decode loop
  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    const startScanning = async () => {
      const hasMediaApi =
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices) &&
        typeof navigator.mediaDevices.getUserMedia === 'function';

      if (!hasMediaApi) {
        if (!cancelled) {
          const insecureContext = typeof window !== 'undefined' && !window.isSecureContext;
          setIsInsecureHttpHint(insecureContext);
          setCameraStatus('unavailable');
          setCameraMessage(
            insecureContext
              ? 'You’re viewing over local Wi-Fi (HTTP). Tap “Take Photo of QR Code” below to open your phone’s native camera directly — the live viewfinder unlocks automatically on HTTPS or localhost.'
              : 'Live camera scanning isn’t available in this browser. Tap “Take Photo of QR Code” below, choose a screenshot, or close to enter the code manually.',
          );
        }
        return;
      }

      setIsInsecureHttpHint(false);
      setCameraStatus('starting');
      setCameraMessage('');
      setTorchSupported(false);
      setTorchOn(false);

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        });
      } catch (err) {
        if (!cancelled) {
          const fallback = getCameraErrorState(err);
          setCameraStatus(fallback.status);
          setCameraMessage(fallback.message);
        }
        return;
      }

      if (cancelled || handledRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      streamRef.current = stream;
      const track = stream.getVideoTracks()[0] ?? null;
      videoTrackRef.current = track;

      if (track && typeof track.getCapabilities === 'function') {
        try {
          const capabilities = track.getCapabilities() as TorchCapabilities;
          setTorchSupported(Boolean(capabilities.torch));
        } catch {
          setTorchSupported(false);
        }
      }

      const video = videoRef.current;
      if (!video) {
        stopCamera();
        return;
      }

      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Keep streaming; playsInline/muted normally succeeds and frame loop checks readyState.
      }

      if (cancelled || handledRef.current) {
        stopCamera();
        return;
      }

      setCameraStatus('active');

      const offscreen = canvasRef.current ?? document.createElement('canvas');
      canvasRef.current = offscreen;

      const tick = (now: number) => {
        if (cancelled || handledRef.current) return;

        if (
          now - lastDecodeAtRef.current >= FRAME_DECODE_INTERVAL_MS &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          video.videoWidth > 0 &&
          video.videoHeight > 0
        ) {
          lastDecodeAtRef.current = now;
          const dims = fitDimensions(video.videoWidth, video.videoHeight, 720);
          try {
            const payload = decodeCanvasWithJsQr(video, offscreen, dims.width, dims.height);
            if (payload) {
              const code = extractVoucherCode(payload);
              if (code) {
                completeValidScan(code);
                return;
              }
              reportInvalidScan(
                'That QR code doesn’t match a Tattoos by Helen voucher (TBH-XXXX-XXXX). Please keep scanning.',
              );
            }
          } catch {
            // Skip malformed frame silently and continue scanning.
          }
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    };

    void startScanning();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, facingMode, retryCount, stopCamera, completeValidScan, reportInvalidScan]);

  // Safety net: ensure tracks stop on unmount even if open stays true
  useEffect(() => stopCamera, [stopCamera]);

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  const handleFlipCamera = () => {
    setScanError('');
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleToggleTorch = async () => {
    const track = videoTrackRef.current;
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      const constraint: TorchConstraintSet = { torch: next };
      await track.applyConstraints({ advanced: [constraint] });
      setTorchOn(next);
    } catch {
      setTorchOn(false);
    }
  };

  const handleFileSelected = async (
    event: ChangeEvent<HTMLInputElement>,
    source: Exclude<UploadSource, null>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setReadingSource(source);
    setScanError('');

    try {
      const img = await loadImageFile(file);
      const offscreen = canvasRef.current ?? document.createElement('canvas');
      canvasRef.current = offscreen;

      const primaryDims = fitDimensions(img.naturalWidth, img.naturalHeight, MAX_UPLOAD_DIMENSION);
      let payload = decodeCanvasWithJsQr(img, offscreen, primaryDims.width, primaryDims.height);

      if (!payload && Math.max(img.naturalWidth, img.naturalHeight) > FALLBACK_UPLOAD_DIMENSION) {
        const secondaryDims = fitDimensions(
          img.naturalWidth,
          img.naturalHeight,
          FALLBACK_UPLOAD_DIMENSION,
        );
        payload = decodeCanvasWithJsQr(img, offscreen, secondaryDims.width, secondaryDims.height);
      }

      if (!payload) {
        reportInvalidScan(
          'We couldn’t find a readable QR code in that image. Try a clearer or closer photo, or enter the voucher code manually.',
          true,
        );
        return;
      }

      const code = extractVoucherCode(payload);
      if (!code) {
        reportInvalidScan(
          'That image contains a QR code, but it isn’t a valid Tattoos by Helen voucher (TBH-XXXX-XXXX).',
          true,
        );
        return;
      }

      completeValidScan(code);
    } catch {
      reportInvalidScan(
        'That file couldn’t be opened as an image. Please try a PNG or JPG photo of the voucher QR code.',
        true,
      );
    } finally {
      setReadingSource(null);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  const isReadingFile = readingSource !== null;
  const cameraBlocked =
    cameraStatus === 'denied' || cameraStatus === 'unavailable' || cameraStatus === 'error';

  const cornerBaseStyle = {
    position: 'absolute' as const,
    width: 24,
    height: 24,
    borderColor: 'var(--rosewood)',
    borderStyle: 'solid' as const,
    borderWidth: 0,
    pointerEvents: 'none' as const,
    zIndex: 3,
  };

  const controlPillStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    padding: '7px 11px',
    borderRadius: 'var(--radius-pill)',
    border: '1px solid rgba(250, 248, 245, 0.35)',
    background: 'rgba(31, 28, 26, 0.68)',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
    color: '#faf8f5',
    fontSize: '0.66rem',
    letterSpacing: '0.1em',
    textTransform: 'uppercase' as const,
    cursor: 'pointer',
  };

  return createPortal(
    <div
      className="overlay-backdrop no-print"
      onClick={handleClose}
      style={{
        zIndex: 200,
        padding:
          'max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left))',
      }}
    >
      <style>{`
        @keyframes tbhQrScanLine {
          0% { top: 14%; opacity: 0.45; }
          50% { top: 84%; opacity: 0.95; }
          100% { top: 14%; opacity: 0.45; }
        }
        .tbh-qr-scanline {
          position: absolute;
          left: 11%;
          right: 11%;
          height: 1.5px;
          background: linear-gradient(90deg, transparent 0%, var(--rosewood) 22%, var(--rosewood-deep) 50%, var(--rosewood) 78%, transparent 100%);
          box-shadow: 0 0 12px rgba(166, 143, 136, 0.7);
          animation: tbhQrScanLine 2.8s ease-in-out infinite;
          pointer-events: none;
          z-index: 2;
        }
        @media (prefers-reduced-motion: reduce) {
          .tbh-qr-scanline {
            animation: none;
            top: 50%;
            opacity: 0.7;
          }
        }
        .tbh-qr-toggle:focus-within {
          box-shadow: 0 0 0 3px rgba(166, 143, 136, 0.25);
          border-color: var(--rosewood-deep);
        }
      `}</style>

      <div
        className="modal-panel"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tbh-qr-scanner-title"
        style={{
          width: 'min(460px, 100%)',
          maxHeight: '88dvh',
          overflowY: 'auto',
          padding: 'clamp(16px, 3vw, 24px)',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 10,
          }}
        >
          <div>
            <span className="eyebrow" style={{ fontSize: '0.68rem' }}>
              Studio Desk · Voucher Check
            </span>
            <h2
              id="tbh-qr-scanner-title"
              className="font-serif"
              style={{
                margin: '4px 0 2px',
                fontSize: 'clamp(1.6rem, 4vw, 1.9rem)',
                fontWeight: 400,
                lineHeight: 1.06,
              }}
            >
              Scan Gift Voucher
            </h2>
            <p className="tiny-muted" style={{ margin: 0, fontSize: '0.78rem' }}>
              Point at the client’s QR code, take a photo, or choose a screenshot.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            aria-label="Close QR scanner"
            onClick={handleClose}
            style={{ padding: 6, minWidth: 36, minHeight: 36, flexShrink: 0 }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Viewfinder */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: 'min(264px, 68vw)',
            aspectRatio: '1 / 1',
            margin: '14px auto',
            borderRadius: 18,
            overflow: 'hidden',
            background: cameraStatus === 'active' ? '#1f1c1a' : 'var(--bg-cream)',
            border: '1px solid var(--hairline)',
          }}
        >
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            aria-label="Live QR code camera preview"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
              opacity: cameraStatus === 'active' ? 1 : 0,
              transform: facingMode === 'user' ? 'scaleX(-1)' : 'none',
              transition: 'opacity 0.28s ease',
            }}
          />

          {/* Fine dusty-rosewood corner brackets */}
          <span
            aria-hidden="true"
            style={{
              ...cornerBaseStyle,
              top: 14,
              left: 14,
              borderTopWidth: 2,
              borderLeftWidth: 2,
              borderTopLeftRadius: 9,
            }}
          />
          <span
            aria-hidden="true"
            style={{
              ...cornerBaseStyle,
              top: 14,
              right: 14,
              borderTopWidth: 2,
              borderRightWidth: 2,
              borderTopRightRadius: 9,
            }}
          />
          <span
            aria-hidden="true"
            style={{
              ...cornerBaseStyle,
              bottom: 14,
              left: 14,
              borderBottomWidth: 2,
              borderLeftWidth: 2,
              borderBottomLeftRadius: 9,
            }}
          />
          <span
            aria-hidden="true"
            style={{
              ...cornerBaseStyle,
              bottom: 14,
              right: 14,
              borderBottomWidth: 2,
              borderRightWidth: 2,
              borderBottomRightRadius: 9,
            }}
          />

          {cameraStatus === 'active' && !matchedCode && (
            <>
              <span aria-hidden="true" className="tbh-qr-scanline" />
              <div
                style={{
                  position: 'absolute',
                  left: 12,
                  right: 12,
                  bottom: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: torchSupported ? 'space-between' : 'flex-end',
                  gap: 8,
                  zIndex: 4,
                }}
              >
                {torchSupported && (
                  <button
                    type="button"
                    aria-label={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
                    aria-pressed={torchOn}
                    onClick={handleToggleTorch}
                    style={{
                      ...controlPillStyle,
                      background: torchOn
                        ? 'rgba(250, 248, 245, 0.92)'
                        : 'rgba(31, 28, 26, 0.68)',
                      color: torchOn ? '#2c2926' : '#faf8f5',
                    }}
                  >
                    {torchOn ? <FlashlightOff size={13} /> : <Flashlight size={13} />}
                    {torchOn ? 'Light Off' : 'Light'}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={
                    facingMode === 'environment'
                      ? 'Switch to front camera'
                      : 'Switch to rear camera'
                  }
                  onClick={handleFlipCamera}
                  style={controlPillStyle}
                >
                  <SwitchCamera size={13} />
                  {facingMode === 'environment' ? 'Front' : 'Rear'}
                </button>
              </div>
            </>
          )}

          {cameraStatus === 'starting' && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: 20,
                textAlign: 'center',
              }}
            >
              <Camera size={26} strokeWidth={1.5} color="var(--rosewood-deep)" />
              <p className="tiny-muted" style={{ margin: 0, fontSize: '0.78rem' }}>
                {facingMode === 'environment' ? 'Opening rear camera…' : 'Opening front camera…'}
              </p>
            </div>
          )}

          {cameraBlocked && !matchedCode && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: 20,
                textAlign: 'center',
              }}
            >
              <CameraOff size={26} strokeWidth={1.5} color="var(--rosewood-deep)" />
              <p className="font-serif" style={{ margin: 0, fontSize: '1.14rem' }}>
                {cameraStatus === 'denied'
                  ? 'Camera access blocked'
                  : isInsecureHttpHint
                    ? 'Use native phone camera'
                    : 'Camera unavailable'}
              </p>
              <p className="tiny-muted" style={{ margin: 0, fontSize: '0.74rem', lineHeight: 1.42 }}>
                Tap “Take Photo of QR Code” below to scan directly with your camera app.
              </p>
            </div>
          )}

          {matchedCode && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(250, 248, 245, 0.94)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: 20,
                textAlign: 'center',
              }}
            >
              <CheckCircle2 size={32} strokeWidth={1.5} color="var(--rosewood-deep)" />
              <div className="eyebrow" style={{ fontSize: '0.64rem' }}>
                Voucher Detected
              </div>
              <div
                style={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: '1.04rem',
                  letterSpacing: '0.1em',
                }}
              >
                {matchedCode}
              </div>
            </div>
          )}
        </div>

        {/* Friendly ivory hint for HTTP LAN / blocked camera */}
        {cameraBlocked && cameraMessage && (
          <div
            className="alert alert-info"
            style={{
              marginBottom: 10,
              padding: '10px 12px',
              fontSize: '0.79rem',
              lineHeight: 1.45,
              background: '#FAF8F5',
              borderColor: 'var(--hairline-strong)',
            }}
          >
            {isInsecureHttpHint ? (
              <Camera size={15} style={{ flexShrink: 0, marginTop: 2, color: 'var(--rosewood-deep)' }} />
            ) : (
              <CameraOff size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            )}
            <span>{cameraMessage}</span>
          </div>
        )}

        {/* Inline scan / upload validation feedback */}
        {scanError && (
          <div
            className="alert alert-error"
            role="alert"
            style={{ marginBottom: 10, padding: '10px 12px', fontSize: '0.8rem' }}
          >
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{scanError}</span>
          </div>
        )}

        {/* Auto-accept toggle */}
        <label
          className="tbh-qr-toggle"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '10px 12px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-cream)',
            border: '1px solid var(--hairline)',
            cursor: 'pointer',
            marginBottom: 12,
          }}
        >
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 400, color: 'var(--ink-primary)' }}>
              Auto-accept &amp; redeem immediately on scan
            </div>
            <div className="tiny-muted" style={{ fontSize: '0.72rem', marginTop: 2 }}>
              {autoAccept
                ? 'Valid vouchers are accepted and redeemed straight away.'
                : 'Loads the voucher into Studio Desk so you can review first.'}
            </div>
          </div>

          <input
            type="checkbox"
            role="switch"
            aria-checked={autoAccept}
            checked={autoAccept}
            onChange={(e) => setAutoAccept(e.target.checked)}
            style={{ position: 'absolute', opacity: 0, width: 1, height: 1, pointerEvents: 'none' }}
          />
          <span
            aria-hidden="true"
            style={{
              position: 'relative',
              width: 40,
              height: 22,
              borderRadius: 'var(--radius-pill)',
              background: autoAccept ? 'var(--rosewood-deep)' : 'var(--hairline-strong)',
              transition: 'background 0.2s ease',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: 2,
                left: autoAccept ? 20 : 2,
                width: 18,
                height: 18,
                borderRadius: '50%',
                background: '#fffdfa',
                boxShadow: '0 1px 4px rgba(44, 41, 38, 0.2)',
                transition: 'left 0.2s ease',
              }}
            />
          </span>
        </label>

        {/* Hidden file inputs: native camera capture + gallery screenshot picker */}
        <input
          ref={nativeCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            void handleFileSelected(e, 'camera');
          }}
          style={{ display: 'none' }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => {
            void handleFileSelected(e, 'gallery');
          }}
          style={{ display: 'none' }}
        />

        {/* Actions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isReadingFile}
            onClick={() => nativeCameraInputRef.current?.click()}
            style={{ width: '100%', padding: '11px 18px' }}
          >
            <Camera size={15} />
            {readingSource === 'camera' ? 'Reading QR Photo…' : 'Take Photo of QR Code'}
          </button>

          <button
            type="button"
            className="btn btn-outline"
            disabled={isReadingFile}
            onClick={() => galleryInputRef.current?.click()}
            style={{ width: '100%', padding: '10px 18px' }}
          >
            <Upload size={14} />
            {readingSource === 'gallery' ? 'Reading Screenshot…' : 'Choose QR Screenshot'}
          </button>

          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: 8,
              flexWrap: 'wrap',
              marginTop: 2,
            }}
          >
            {cameraBlocked && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setScanError('');
                  setRetryCount((n) => n + 1);
                }}
              >
                <RefreshCw size={13} />
                Retry Camera
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleClose}>
              Close &amp; Enter Manually
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
