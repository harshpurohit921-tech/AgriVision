import { supabase } from './supabase';

export const CROP_MEDIA_BUCKET = 'crop-media';
export const REPORTS_BUCKET = 'reports';

export interface UploadedMediaResult {
  paths: string[];
  errors: string[];
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'file';
}

/**
 * Uploads selected crop images or videos to Supabase Storage under
 * `{userId}/{scanId}/{timestamp}_{filename}` when Supabase is configured.
 */
export async function uploadCropMedia(
  userId: string,
  scanId: string,
  files: File[]
): Promise<UploadedMediaResult> {
  if (!supabase || files.length === 0) {
    return { paths: [], errors: [] };
  }

  const paths: string[] = [];
  const errors: string[] = [];

  for (const file of files) {
    const safeName = sanitizeFileName(file.name);
    const objectPath = `${userId}/${scanId}/${Date.now()}_${safeName}`;
    const { error } = await supabase.storage
      .from(CROP_MEDIA_BUCKET)
      .upload(objectPath, file, {
        cacheControl: '3600',
        contentType: file.type || undefined,
        upsert: false,
      });

    if (error) {
      errors.push(`${file.name}: ${error.message}`);
    } else {
      paths.push(objectPath);
    }
  }

  return { paths, errors };
}

/**
 * Creates a short-lived signed URL for viewing a private crop-media object.
 */
export async function createSignedMediaUrl(
  objectPath: string,
  expiresInSeconds = 3600
): Promise<string | null> {
  if (!supabase || !objectPath) return null;
  const { data, error } = await supabase.storage
    .from(CROP_MEDIA_BUCKET)
    .createSignedUrl(objectPath, expiresInSeconds);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/**
 * Deletes one or more private crop-media objects owned by the authenticated user.
 */
export async function deleteCropMedia(objectPaths: string[]): Promise<void> {
  if (!supabase || objectPaths.length === 0) return;
  await supabase.storage.from(CROP_MEDIA_BUCKET).remove(objectPaths);
}
