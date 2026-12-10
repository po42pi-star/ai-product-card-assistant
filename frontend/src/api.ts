export async function api<T>(url: string, method = "GET", data?: object): Promise<T> {
  const form = data instanceof FormData;
  const response = await fetch(`/api${url}`, {
    method,
    headers: data && !form ? { "Content-Type": "application/json" } : undefined,
    body: data ? (form ? data : JSON.stringify(data)) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof result?.detail === "string" ? result.detail : "Не удалось выполнить запрос. Проверьте ввод и повторите.");
  }
  return result as T;
}

export function asText(value: string) {
  return value.split("\n").map(line => line.trim()).filter(Boolean);
}
