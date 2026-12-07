import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { Modal } from "./Modal";
import { CloseIcon, SaveIcon } from "./icons";

/** Scan a barcode with the device camera. Falls back to typing the number. */
export function BarcodeScanner({ onDetected, onClose }: { onDetected: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState("");

  useEffect(() => {
    let controls: IScannerControls | undefined;
    let done = false;
    const reader = new BrowserMultiFormatReader();

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser can't open the camera. Type the barcode number below.");
      return;
    }

    reader
      .decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
        videoRef.current!,
        (result) => {
          if (result && !done) {
            done = true;
            navigator.vibrate?.(80);
            controls?.stop();
            onDetected(result.getText());
          }
        },
      )
      .then((c) => {
        controls = c;
        if (done) c.stop();
      })
      .catch((e: Error) => {
        setError(
          e.name === "NotAllowedError"
            ? "Camera access was blocked. Allow camera access for this site, or type the barcode number below."
            : "Couldn't start the camera. Type the barcode number below.",
        );
      });

    return () => {
      done = true;
      controls?.stop();
    };
  }, [onDetected]);

  return (
    <Modal title="Scan barcode" onClose={onClose}>
      <div className="scanner stack">
        {error ? (
          <div className="alert alert-error">{error}</div>
        ) : (
          <div className="frame">
            <video ref={videoRef} muted playsInline />
          </div>
        )}
        <p className="muted">Hold the barcode inside the frame. It scans automatically.</p>
        <form
          className="input-group"
          onSubmit={(e) => {
            e.preventDefault();
            if (manual.trim()) onDetected(manual.trim());
          }}
        >
          <input
            inputMode="numeric"
            placeholder="Or type the barcode number"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            aria-label="Barcode number"
          />
          <button type="submit" disabled={!manual.trim()}><SaveIcon />Use number</button>
        </form>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Cancel</button>
      </div>
    </Modal>
  );
}
