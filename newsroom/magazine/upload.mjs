/** Puts the finished magazine PDF (or its web cover, with content type image/jpeg) in the site's Blob store with the one-file token the site gave the run. Prints { url }. */
import { readFile } from 'node:fs/promises'
import { put } from '@vercel/blob/client'

const [file, pathname, contentType = 'application/pdf'] = process.argv.slice(2)
const body = await readFile(file)
const blob = await put(pathname, body, { access: 'public', token: process.env.BLOB_TOKEN, contentType, multipart: body.length > 20e6 })
console.log(JSON.stringify({ url: blob.url }))
