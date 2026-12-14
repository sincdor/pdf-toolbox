/** Cache LRU simples: ao passar do limite, descarta a entrada usada há mais tempo. */
export interface Lru<K, V> {
  has(key: K): boolean;
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  delete(key: K): boolean;
  /** Devolve todas as entradas (da mais antiga para a mais recente). */
  entries(): [K, V][];
  clear(): void;
}

export function createLru<K, V>(limit: number, onEvict?: (key: K, value: V) => void): Lru<K, V> {
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`limite inválido: ${limit}`);
  const map = new Map<K, V>();
  const evict = () => {
    while (map.size > limit) {
      const first = map.keys().next();
      if (first.done) return;
      const value = map.get(first.value)!; // o valor tem de sair ANTES de apagar a entrada
      map.delete(first.value);
      onEvict?.(first.value, value);
    }
  };
  return {
    has: (key) => map.has(key),
    get: (key) => {
      if (!map.has(key)) return undefined;
      const value = map.get(key)!;
      // refresca a ordem de utilização
      map.delete(key);
      map.set(key, value);
      return value;
    },
    set: (key, value) => {
      // voltar a inserir também refresca a ordem de utilização
      map.delete(key);
      map.set(key, value);
      evict();
    },
    delete: (key) => map.delete(key),
    entries: () => [...map.entries()],
    clear: () => map.clear(),
  };
}
