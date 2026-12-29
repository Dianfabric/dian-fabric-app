"use client";
import { useState, useRef, useCallback } from "react";
import ReactCrop, { type Crop, type PixelCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";

export type CroppedRegion = {
  id: string;
  file: File;
  preview: string; // 크롭된 썸네일 URL
};

type Props = {
  imageUrl: string;       // 원본 이미지 URL (object URL)
  originalFile: File;     // 원본 파일
  onComplete: (regions: CroppedRegion[]) => void;
  onSearchFullImage: () => void;
  onCancel: () => void;
};

function getCroppedCanvas(
  image: HTMLImageElement,
  crop: PixelCrop,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const scaleX = image.naturalWidth / image.width;
  const scaleY = image.naturalHeight / image.height;
  canvas.width = crop.width * scaleX;
  canvas.height = crop.height * scaleY;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(
    image,
    crop.x * scaleX,
    crop.y * scaleY,
    crop.width * scaleX,
    crop.height * scaleY,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return canvas;
}

function canvasToFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      resolve(new File([blob!], name, { type: "image/jpeg" }));
    }, "image/jpeg", 0.9);
  });
}

export default function ImageCropSelector({
  imageUrl,
  originalFile,
  onComplete,
  onSearchFullImage,
  onCancel,
}: Props) {
  const [crop, setCrop] = useState<Crop>();
  const [regions, setRegions] = useState<CroppedRegion[]>([]);
  const imgRef = useRef<HTMLImageElement>(null);

  // 지금 상자로 고른 부분을 파일로 만든다 (상자가 없으면 null)
  const cropToRegion = useCallback(async (): Promise<CroppedRegion | null> => {
    if (!crop || !imgRef.current) return null;
    if (!crop.width || !crop.height) return null;

    const pixelCrop: PixelCrop = {
      x: crop.unit === "%" ? (crop.x / 100) * imgRef.current.width : crop.x,
      y: crop.unit === "%" ? (crop.y / 100) * imgRef.current.height : crop.y,
      width: crop.unit === "%" ? (crop.width / 100) * imgRef.current.width : crop.width,
      height: crop.unit === "%" ? (crop.height / 100) * imgRef.current.height : crop.height,
      unit: "px",
    };

    const canvas = getCroppedCanvas(imgRef.current, pixelCrop);
    const preview = canvas.toDataURL("image/jpeg", 0.8);
    const idx = regions.length + 1;
    const file = await canvasToFile(canvas, `${originalFile.name}-crop-${idx}.jpg`);

    return { id: `crop-${Date.now()}-${idx}`, file, preview };
  }, [crop, regions.length, originalFile.name]);

  const addRegion = useCallback(async () => {
    const region = await cropToRegion();
    if (!region) return;
    setRegions((prev) => [...prev, region]);
    setCrop(undefined);
  }, [cropToRegion]);

  const removeRegion = useCallback((id: string) => {
    setRegions((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleSearch = useCallback(async () => {
    const current = await cropToRegion();
    const all = current ? [...regions, current] : regions;
    if (all.length > 0) onComplete(all);
  }, [regions, cropToRegion, onComplete]);

  const hasCrop = !!crop?.width && !!crop?.height;
  const searchCount = regions.length + (hasCrop ? 1 : 0);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-[900px] w-full max-h-[90vh] overflow-y-auto shadow-2xl">
        {/* 헤더 */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h2 className="text-lg font-extrabold">찾을 원단에 상자를 맞춰주세요</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              가구·공간 사진은 원단만 상자 안에 들어와야 비슷한 원단이 나와요
            </p>
          </div>
          <button
            onClick={onCancel}
            className="text-gray-400 hover:text-gray-600 p-2"
          >
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* 크롭 영역 */}
        <div className="p-6">
          <div className="relative bg-gray-50 rounded-2xl overflow-hidden flex items-center justify-center">
            <ReactCrop
              crop={crop}
              onChange={(c) => setCrop(c)}
              className="max-h-[50vh]"
            >
              <img
                ref={imgRef}
                src={imageUrl}
                alt="원본 이미지"
                onLoad={(e) => {
                  // 가운데 정사각형 (짧은 변의 45%)에서 시작
                  const { width, height } = e.currentTarget;
                  const side = Math.min(width, height) * 0.45;
                  setCrop({ unit: "px", x: (width - side) / 2, y: (height - side) / 2, width: side, height: side });
                }}
                style={{ maxHeight: "50vh", width: "auto" }}
                crossOrigin="anonymous"
              />
            </ReactCrop>
          </div>

          {/* 영역 추가 버튼 */}
          <div className="flex justify-center mt-4">
            <button
              onClick={addRegion}
              disabled={!hasCrop}
              className="px-4 py-2 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold disabled:opacity-30 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              다른 원단도 함께 찾기
            </button>
          </div>
        </div>

        {/* 선택된 영역들 */}
        {regions.length > 0 && (
          <div className="px-6 pb-4">
            <p className="text-sm font-semibold text-gray-600 mb-3">
              선택된 영역 ({regions.length}개)
            </p>
            <div className="flex gap-3 flex-wrap">
              {regions.map((region, idx) => (
                <div key={region.id} className="relative group">
                  <div className="w-20 h-20 rounded-xl overflow-hidden border-2 border-[#1E2A3A] shadow-sm">
                    <img
                      src={region.preview}
                      alt={`영역 ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {/* 번호 */}
                  <div className="absolute -top-2 -left-2 w-6 h-6 bg-[#1E2A3A] text-white rounded-full flex items-center justify-center text-xs font-bold shadow">
                    {idx + 1}
                  </div>
                  {/* 삭제 */}
                  <button
                    onClick={() => removeRegion(region.id)}
                    className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow"
                  >
                    <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 하단 버튼 */}
        <div className="sticky bottom-0 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2 px-6 py-4 border-t border-gray-100 bg-gray-50 rounded-b-3xl">
          <button
            onClick={onSearchFullImage}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-600 underline hover:bg-gray-100 transition-colors"
          >
            원단만 찍은 사진이에요
          </button>
          <button
            onClick={handleSearch}
            disabled={searchCount === 0}
            className="px-5 sm:px-8 py-3 sm:py-2.5 rounded-xl bg-gradient-gold text-white text-sm font-bold disabled:opacity-30 hover:shadow-lg transition-all flex items-center justify-center gap-2"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            {searchCount > 1 ? `${searchCount}곳으로 찾기` : "이 부분으로 찾기"}
          </button>
        </div>
      </div>
    </div>
  );
}
