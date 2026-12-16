/**
 * Client-side high performance image compressor for playlist artwork & avatars.
 * Scales down to optimal square/dimensions and exports lightweight WebP/JPEG data URL.
 */
export async function processImageUpload(file, maxDimension = 500, quality = 0.85) {
  return new Promise((resolve, reject) => {
    if (!file) {
      return reject(new Error('No file selected'));
    }
    if (!file.type || !file.type.startsWith('image/')) {
      return reject(new Error('Selected file must be an image'));
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed reading image file'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Failed decoding image'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Resize down proportionally if exceeding maxDimension
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        try {
          const dataUrl = canvas.toDataURL('image/webp', quality);
          if (dataUrl && dataUrl.startsWith('data:image/webp')) {
            return resolve(dataUrl);
          }
        } catch {}

        const fallbackUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(fallbackUrl);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}
