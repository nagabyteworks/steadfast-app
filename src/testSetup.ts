import { afterEach, vi } from 'vitest'

class MemoryStorage {
  private readonly values = new Map<string, string>()

  get length() {
    return this.values.size
  }

  clear() {
    for (const key of this.values.keys()) Reflect.deleteProperty(this, key)
    this.values.clear()
  }

  getItem(key: string) {
    return this.values.get(key) ?? null
  }

  key(index: number) {
    return Array.from(this.values.keys())[index] ?? null
  }

  removeItem(key: string) {
    this.values.delete(key)
    Reflect.deleteProperty(this, key)
  }

  setItem(key: string, value: string) {
    const storedValue = String(value)
    this.values.set(key, storedValue)
    Object.defineProperty(this, key, {
      configurable: true,
      enumerable: true,
      value: storedValue,
      writable: true
    })
  }
}

const storage = new MemoryStorage()
vi.stubGlobal('localStorage', storage)

afterEach(() => {
  storage.clear()
})
