const MAX_EDGE = 1280;
export const MAX_PHOTO_BYTES = 600 * 1024;

const toJpeg = (canvas, quality) => new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));

/** Redraws a photo smaller, as JPEG. Redrawing also leaves out location and camera details. */
export async function shrinkPhoto(file) {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const canvas = document.createElement("canvas");
    let scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
    let quality = 0.7;
    for (let attempt = 0; attempt < 4; attempt++) {
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      // JPEG has no transparency; without this, see-through areas turn black.
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await toJpeg(canvas, quality);
      if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
      scale *= 0.8;
      quality -= 0.1;
    }
    throw new Error("Photo is too large.");
  } finally {
    image.close?.();
  }
}
