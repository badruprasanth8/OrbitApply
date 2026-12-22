import { useRef, useState } from 'react';
import { Camera, Trash2, EyeOff, Eye } from 'lucide-react';
import { initialsFor } from '../lib/resumeDesign';

/**
 * Circular headshot uploader with zoom/crop preview and a strict-ATS hide toggle.
 * Outputs a square-cropped base64 data URL sized for print (256px).
 */
export function PhotoUploader({
  photoUrl,
  showPhoto,
  fullName,
  onChange,
  notify,
}: {
  photoUrl?: string;
  showPhoto: boolean;
  fullName: string;
  onChange: (patch: { photoUrl?: string; showPhoto?: boolean }) => void;
  notify?: (msg: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [zoom, setZoom] = useState(1);
  const [rawSrc, setRawSrc] = useState<string | null>(null);

  const cropToSquare = (src: string, scale: number): Promise<string> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const out = 256;
        const canvas = document.createElement('canvas');
        canvas.width = out;
        canvas.height = out;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('canvas_unavailable'));
        const side = Math.min(img.width, img.height) / scale;
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('image_decode_failed'));
      img.src = src;
    });

  const handleFile = (file: File) => {
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      notify?.('Unsupported image type — use PNG, JPG or WebP');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      notify?.('Image too large — keep it under 8 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result);
      try {
        const cropped = await cropToSquare(dataUrl, zoom);
        onChange({ photoUrl: cropped, showPhoto: true });
        setRawSrc(null);
        notify?.('Photo added — templates with a photo slot will use it');
      } catch {
        notify?.('Could not process that image');
      }
    };
    reader.readAsDataURL(file);
  };

  const reCrop = async (nextZoom: number) => {
    setZoom(nextZoom);
    if (!rawSrc && !photoUrl) return;
    try {
      const cropped = await cropToSquare(rawSrc ?? photoUrl!, nextZoom);
      onChange({ photoUrl: cropped });
    } catch {
      /* keep previous crop */
    }
  };

  const mono = initialsFor(fullName);

  return (
    <div data-testid="photo-uploader" className="flex items-start gap-4">
      {/* circular preview */}
      <div className="relative shrink-0">
        <div
          className={`w-20 h-20 rounded-full overflow-hidden border flex items-center justify-center transition-opacity ${
            showPhoto ? 'border-[#E2E6EA] bg-[#F1F3F5]' : 'border-dashed border-[#D5DBE1] bg-[#F8F9FA] opacity-50'
          }`}
        >
          {photoUrl && showPhoto ? (
            <img src={photoUrl} alt="Profile headshot" data-testid="photo-preview" className="w-full h-full object-cover" />
          ) : photoUrl && !showPhoto ? (
            <EyeOff size={20} className="text-[#98A2B3]" />
          ) : mono ? (
            <span className="text-xl font-bold text-[#5B6470]">{mono}</span>
          ) : (
            <Camera size={20} className="text-[#98A2B3]" />
          )}
        </div>
        <button
          data-testid="photo-upload-trigger"
          onClick={() => fileRef.current?.click()}
          className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#0066CC] text-white flex items-center justify-center shadow hover:bg-[#0052A3]"
          title="Upload photo"
        >
          <Camera size={13} />
        </button>
        <input
          ref={fileRef}
          data-testid="photo-file-input"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              setRawSrc(null);
              handleFile(f);
              const reader = new FileReader();
              reader.onload = () => setRawSrc(String(reader.result));
              reader.readAsDataURL(f);
            }
            e.target.value = '';
          }}
        />
      </div>

      <div className="flex-1 min-w-0 space-y-2">
        <div className="text-xs font-semibold text-[#1F2937]">Profile Photo</div>
        {photoUrl ? (
          <>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-[#5B6470] uppercase tracking-wide">Zoom</span>
              <input
                data-testid="photo-zoom-slider"
                type="range"
                min={1}
                max={2.5}
                step={0.05}
                value={zoom}
                onChange={(e) => reCrop(Number(e.target.value))}
                className="w-28 accent-[#0066CC]"
              />
              <button
                data-testid="photo-remove"
                onClick={() => {
                  onChange({ photoUrl: undefined });
                  setZoom(1);
                  setRawSrc(null);
                  notify?.('Photo removed — monogram fallback will show');
                }}
                className="text-[#98A2B3] hover:text-[#BE123C] transition-colors"
                title="Remove photo"
              >
                <Trash2 size={13} />
              </button>
            </div>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <button
                data-testid="photo-hide-toggle"
                role="switch"
                aria-checked={!showPhoto}
                onClick={() => {
                  onChange({ showPhoto: !showPhoto });
                  notify?.(!showPhoto ? 'Photo visible on photo-capable templates' : 'Photo hidden — strict US ATS mode');
                }}
                className={`w-8 h-4.5 h-[18px] rounded-full transition-colors relative ${!showPhoto ? 'bg-[#F59E0B]' : 'bg-[#E2E6EA]'}`}
              >
                <span className={`absolute top-[2px] w-3.5 h-3.5 w-[14px] h-[14px] rounded-full bg-white shadow transition-all ${!showPhoto ? 'left-[16px]' : 'left-[2px]'}`} />
              </button>
              <span className="text-[11px] text-[#5B6470] flex items-center gap-1">
                {!showPhoto ? <EyeOff size={11} /> : <Eye size={11} />}
                Hide Photo for Strict US ATS
              </span>
            </label>
          </>
        ) : (
          <p className="text-[11px] text-[#5B6470] leading-snug">
            Optional — used by photo-capable templates. When empty, a clean initials monogram fills the slot; strict ATS templates never show it.
          </p>
        )}
      </div>
    </div>
  );
}
