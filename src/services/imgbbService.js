// ImgBB image hosting service.
// Mirrors the working Assignment_09 implementation: the client sends the raw file
// as multipart/form-data; we convert it to base64 and POST it to the ImgBB API.
// The API key lives only on the server (never in the browser bundle).

const IMGBB_UPLOAD_URL = 'https://api.imgbb.com/1/upload';

export class ImgBBError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'ImgBBError';
    this.status = status;
  }
}

/**
 * Upload an image buffer to ImgBB and return the hosted URLs.
 * @param {Buffer} buffer - raw image bytes
 * @param {string} [name] - optional base filename (without extension)
 * @returns {Promise<{url:string, displayUrl:string, thumbUrl:string, deleteUrl:string|null, id:string|null, hosted:'imgbb'}>}
 */
export const uploadImageToImgBB = async (buffer, name = '') => {
  const apiKey = process.env.IMGBB_API_KEY;
  if (!apiKey || apiKey.includes('your_')) {
    throw new ImgBBError(
      'Image hosting is not configured (IMGBB_API_KEY is missing).',
      503
    );
  }

  const upload = new FormData();
  upload.append('image', buffer.toString('base64'));
  const cleanName = (name || '').replace(/\.[^.]+$/, '').slice(0, 31);
  if (cleanName) upload.append('name', cleanName);

  let response;
  try {
    response = await fetch(`${IMGBB_UPLOAD_URL}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      body: upload,
      cache: 'no-store',
    });
  } catch {
    throw new ImgBBError('Could not reach ImgBB. Please try again.', 502);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success || !payload?.data?.url) {
    throw new ImgBBError(payload?.error?.message || 'ImgBB rejected the upload.', 502);
  }

  return {
    url: payload.data.url,
    displayUrl: payload.data.display_url ?? payload.data.url,
    thumbUrl: payload.data.thumb?.url ?? payload.data.url,
    deleteUrl: payload.data.delete_url ?? null,
    id: payload.data.id ?? null,
    hosted: 'imgbb',
  };
};

export default uploadImageToImgBB;
