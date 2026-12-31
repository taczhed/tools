import type { Mode } from './enhance.ts'
import type { Corners } from './geometry.ts'
import type { Rotation } from './scan.ts'

export interface Page {
  id: string
  /** Order in the document; values need not be consecutive. */
  position: number
  photo: Blob
  corners: Corners
  /** False when detection was unsure and nobody has checked the corners yet. */
  cornersOk: boolean
  mode: Mode
  rotation: Rotation
  jpeg: Blob
  width: number
  height: number
  thumbnail: Blob
}

/** Document draft in IndexedDB. Survives the page reload after returning from the camera. */
const STORE = 'pages'
let connection: Promise<IDBDatabase> | undefined

function open(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('image-to-pdf', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return connection
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const transaction = (await open()).transaction(STORE, mode)
  return new Promise((resolve, reject) => {
    const request = action(transaction.objectStore(STORE))
    transaction.oncomplete = () => resolve(request?.result as T)
    transaction.onabort = transaction.onerror = () => reject(transaction.error)
  })
}

export async function loadPages(): Promise<Page[]> {
  const pages = await run<Page[]>('readonly', (store) => store.getAll())
  return pages.sort((a, b) => a.position - b.position)
}

export const savePages = (...pages: Page[]) =>
  run<void>('readwrite', (store) => pages.forEach((page) => void store.put(page)))

export const deletePage = (id: string) => run('readwrite', (store) => store.delete(id))

export const deleteAllPages = () => run('readwrite', (store) => store.clear())
