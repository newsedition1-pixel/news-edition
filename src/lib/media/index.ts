import 'server-only'
import { deleteFromCloudinary } from '@/lib/cloudinary'
import { blobConnected, deleteFromBlob } from './blobStore'

/** Deletes a stored picture wherever it is (Blob copies and the old Cloudinary original). Never throws. */
export async function deleteMedia(publicId: string | null | undefined): Promise<void> {
  if (!publicId) return
  // Cloudinary may no longer answer (account closed); never let it hold up the request for long.
  const cloudinary = Promise.race([deleteFromCloudinary(publicId), new Promise((resolve) => setTimeout(resolve, 5000))])
  await Promise.allSettled([blobConnected() ? deleteFromBlob(publicId) : Promise.resolve(), cloudinary])
}
