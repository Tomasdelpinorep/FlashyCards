import { AVATAR_MAX_BYTES } from '../../shared/schemas'

const SIZE = 160

/**
 * The middle square of a picture as a small JPEG, ready to upload. Drawing it again also drops
 * everything else in the file, such as where the photo was taken. Browsers turn a photo upright (its EXIF
 * orientation) when they draw an <img>. Throws when the file isn't a picture this browser can read.
 */
export async function squareJpeg(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SIZE
    const ctx = canvas.getContext('2d')
    if (!ctx || side === 0) throw new Error('cannot draw the picture')
    // JPEG has no transparency: without this, clear areas turn black.
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, SIZE, SIZE)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE)
    for (const quality of [0.85, 0.6, 0.3]) {
      const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (jpeg?.type === 'image/jpeg' && jpeg.size <= AVATAR_MAX_BYTES) return jpeg
    }
    throw new Error('cannot shrink the picture')
  } finally {
    URL.revokeObjectURL(url)
  }
}
