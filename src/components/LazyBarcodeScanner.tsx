import { lazy, Suspense } from "react";
import { Modal } from "./Modal";

const Scanner = lazy(() => import("./BarcodeScanner").then((m) => ({ default: m.BarcodeScanner })));

export function BarcodeScanner(props: { onDetected: (code: string) => void; onClose: () => void }) {
  return (
    <Suspense fallback={<Modal title="Scan barcode" onClose={props.onClose}><p>Starting camera…</p></Modal>}>
      <Scanner {...props} />
    </Suspense>
  );
}
