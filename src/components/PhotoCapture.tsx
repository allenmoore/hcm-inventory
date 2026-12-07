import { useEffect, useRef, useState } from "react";
import { ItemImage } from "./ItemImage";
import { CameraIcon, PhotoIcon, RemovePhotoIcon } from "./icons";

/**
 * Take a photo with the phone's camera (or pick a file on desktop).
 * `capture="environment"` opens the rear camera directly on iOS and Android.
 */
export function PhotoCapture({
  existingPath,
  file,
  onFile,
  onRemove,
}: {
  existingPath: string | null;
  file: File | null;
  onFile: (f: File) => void;
  onRemove: () => void;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) onFile(f);
    e.target.value = "";
  };

  return (
    <div className="stack">
      {preview ? (
        <img src={preview} className="photo-preview" alt="New item photo" />
      ) : existingPath ? (
        <ItemImage path={existingPath} className="photo-preview" alt="Item photo" />
      ) : null}
      <div className="row">
        <button type="button" className="btn-secondary" onClick={() => cameraRef.current?.click()}>
          <CameraIcon />
          Take photo
        </button>
        <button type="button" className="btn-secondary" onClick={() => libraryRef.current?.click()}>
          <PhotoIcon />
          Choose photo
        </button>
        {(preview || existingPath) && (
          <button type="button" className="btn-link icon-link" onClick={onRemove}><RemovePhotoIcon />Remove photo</button>
        )}
      </div>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
      <input ref={libraryRef} type="file" accept="image/*" hidden onChange={pick} />
    </div>
  );
}
