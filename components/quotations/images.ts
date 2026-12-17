import { isQuotationImage, MAX_IMAGE_BYTES } from "@/lib/quotations/model";

export async function quotationImage(file: Blob) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 12_000_000) {
    throw new Error("Choose a PNG, JPEG or WebP image smaller than 12 MB.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1500 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image processing is unavailable.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.72, 0.55, 0.4]) {
      const url = canvas.toDataURL("image/jpeg", quality);
      if (isQuotationImage(url) && url.length * 0.75 < MAX_IMAGE_BYTES) return url;
    }
    throw new Error("This image is too large after compression. Resize it and try again.");
  } finally { bitmap.close(); }
}
