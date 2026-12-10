import { useRef, useState } from "react";

interface SignaturePadProps {
  value: string;
  onChange: (dataUrl: string) => void;
}

export function SignaturePad({ value, onChange }: SignaturePadProps) {
  const [tab, setTab] = useState<"draw" | "type" | "upload">("draw");
  const [typed, setTyped] = useState("Alice Kumar");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  const exportTyped = (text: string) => {
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 140;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#0f172a";
    ctx.font = "italic 48px Georgia, serif";
    ctx.textBaseline = "middle";
    ctx.fillText(text || "Signature", 20, 72);
    onChange(c.toDataURL("image/png"));
  };

  const clearCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    onChange("");
  };

  return (
    <div className="space-y-3 rounded-xl border border-line bg-bg p-3">
      <div className="flex gap-1.5 text-xs">
        {(["draw", "type", "upload"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setTab(k);
              if (k === "type") exportTyped(typed);
            }}
            className={`rounded-lg px-3 py-1.5 font-medium capitalize ${
              tab === k ? "bg-accent text-accent-ink" : "bg-surface text-mute hover:text-ink"
            }`}
          >
            {k}
          </button>
        ))}
      </div>

      {tab === "draw" && (
        <div>
          <canvas
            ref={canvasRef}
            width={420}
            height={130}
            onPointerDown={(e) => {
              const c = canvasRef.current!;
              c.setPointerCapture(e.pointerId);
              const r = c.getBoundingClientRect();
              const ctx = c.getContext("2d")!;
              ctx.strokeStyle = "#0f172a";
              ctx.lineWidth = 2.8;
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.moveTo(((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height);
              drawing.current = true;
            }}
            onPointerMove={(e) => {
              if (!drawing.current) return;
              const c = canvasRef.current!;
              const r = c.getBoundingClientRect();
              const ctx = c.getContext("2d")!;
              ctx.lineTo(((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height);
              ctx.stroke();
            }}
            onPointerUp={() => {
              drawing.current = false;
              if (canvasRef.current) onChange(canvasRef.current.toDataURL("image/png"));
            }}
            className="w-full cursor-crosshair touch-none rounded-lg border border-line bg-white"
          />
          <button type="button" onClick={clearCanvas} className="mt-1.5 text-xs text-mute hover:text-ink hover:underline">
            Clear signature
          </button>
        </div>
      )}

      {tab === "type" && (
        <div className="space-y-2">
          <input
            type="text"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              exportTyped(e.target.value);
            }}
            placeholder="Type your signature"
            className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm"
          />
          {value && <img src={value} alt="Typed signature preview" className="h-14 rounded border border-line bg-white px-2" />}
        </div>
      )}

      {tab === "upload" && (
        <input
          type="file"
          accept="image/png,image/jpeg"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const reader = new FileReader();
            reader.onload = () => typeof reader.result === "string" && onChange(reader.result);
            reader.readAsDataURL(f);
          }}
          className="text-xs text-mute"
        />
      )}
    </div>
  );
}
