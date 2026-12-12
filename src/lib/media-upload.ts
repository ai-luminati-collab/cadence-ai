/**
 * Client-side image compressor + Supabase Storage uploader.
 * Keeps `brands.data` JSONB tiny by uploading compressed images to `/api/media/upload`
 * and returning a lightweight public HTTPS URL (with safe compressed data-URL fallback).
 */

function fileToCompressedBlobAndDataUrl(
  file: File,
  maxDim = 1200,
  rasterOnly = false,
): Promise<{ blob: Blob; dataUrl: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const raw = String(reader.result || '')
      if (!rasterOnly && (!raw.startsWith('data:image/') || raw.startsWith('data:image/svg'))) {
        resolve({ blob: file, dataUrl: raw, mime: file.type || 'image/svg+xml' })
        return
      }
      const img = new Image()
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve({ blob: file, dataUrl: raw, mime: file.type || 'image/jpeg' })
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        const targetMime = !rasterOnly && file.type === 'image/png' ? 'image/png' : 'image/jpeg'
        const quality = targetMime === 'image/jpeg' ? 0.85 : undefined
        const dataUrl = canvas.toDataURL(targetMime, quality)
        canvas.toBlob(
          (b) => resolve({ blob: b || file, dataUrl, mime: targetMime }),
          targetMime,
          quality
        )
      }
      img.onerror = () => rasterOnly
        ? reject(new Error('I couldn’t open that photo. Choose a JPEG, PNG or WebP.'))
        : resolve({ blob: file, dataUrl: raw, mime: file.type || 'image/jpeg' })
      img.src = raw
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export async function compressAndUploadBrandImage(
  file: File,
  brandId?: string,
  maxDim = 1200
): Promise<string> {
  const { blob, dataUrl, mime } = await fileToCompressedBlobAndDataUrl(file, maxDim)
  try {
    const ext = mime === 'image/png' ? 'png' : mime === 'image/svg+xml' ? 'svg' : 'jpg'
    const uploadFile = new File([blob], file.name || `asset.${ext}`, { type: mime })
    const form = new FormData()
    form.append('file', uploadFile)
    if (brandId) form.append('brandId', brandId)

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const res = await fetch('/api/media/upload', {
        method: 'POST',
        body: form,
        signal: controller.signal,
      })
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string }
      if (res.ok && json.ok && json.url && json.url.startsWith('https://')) {
        return json.url
      }
    } finally {
      clearTimeout(timer)
    }
  } catch {
    // Graceful fallback to compact compressed data URL when storage bucket is offline
  }
  return dataUrl
}

export const chatPhotoAccept = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif'
const maxChatPhotoBytes = 4 * 1024 * 1024

export async function uploadChatPhoto(file: File, brandId: string): Promise<string> {
  if (!file.size) throw new Error('That photo is empty. Choose another one.')
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  const nativeType = extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg'
    : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : undefined
  const type = !file.type || file.type === 'application/octet-stream' ? nativeType || '' : file.type
  const original = /^(?:image\/(?:jpeg|png|webp))$/.test(type) && file.size <= maxChatPhotoBytes
  let upload = original ? new File([file], file.name, { type }) : file
  if (!original) {
    if (/svg|gif/i.test(type)) throw new Error('Choose a JPEG, PNG or WebP photo.')
    const { blob, mime } = await fileToCompressedBlobAndDataUrl(file, 1800, true)
    if (blob === file) throw new Error('I couldn’t resize that photo. Choose a smaller copy.')
    upload = new File([blob], 'product-photo.jpg', { type: mime })
    if (!upload.size || upload.size > maxChatPhotoBytes) {
      throw new Error('That photo is still too large. Choose a smaller copy.')
    }
  }
  const body = new FormData()
  body.set('brandId', brandId)
  body.set('file', upload)
  body.set('kind', 'chat-photo')
  const response = await fetch('/api/media/upload', { method: 'POST', body, signal: AbortSignal.timeout(30_000) })
    .catch(() => { throw new Error('The upload didn’t finish. Choose the photo again to retry.') })
  const result = await response.json().catch(() => null) as { url?: string; error?: string } | null
  if (response.ok && result?.url?.startsWith('https://')) return result.url
  throw new Error(result?.error || 'I couldn’t upload that photo. Choose it again to retry.')
}
