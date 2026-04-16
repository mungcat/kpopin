export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`/bms-api${path}`, init);
}
