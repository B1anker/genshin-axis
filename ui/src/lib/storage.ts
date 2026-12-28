const prefix = 'teyvat.v1.'

function read(storage: () => Storage, key: string, fallback: any) {
  try {
    return JSON.parse(storage().getItem(prefix + key)) ?? fallback
  } catch {
    return fallback
  }
}

/** Returns false when the browser refuses, such as in private mode or over quota. */
function write(storage: () => Storage, key: string, data: any) {
  try {
    if (data == null) storage().removeItem(prefix + key)
    else storage().setItem(prefix + key, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

// Reading the global itself can throw, so it is only touched inside the try.
const local = () => localStorage
const session = () => sessionStorage

export const readLocal = (key: string, fallback: any) => read(local, key, fallback)
export const writeLocal = (key: string, data: any) => write(local, key, data)
export const readSession = (key: string, fallback: any) => read(session, key, fallback)
export const writeSession = (key: string, data: any) => write(session, key, data)

/** Forget what the calculator shows on load. Saved teams and characters stay. */
export function resetCalculator() {
  writeLocal('current', null)
  writeLocal('baseline', null)
  writeSession('lastSim', null)
}
