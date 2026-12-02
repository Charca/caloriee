export async function api<T = any>(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
  key?: string,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(method !== "GET"
          ? { "Idempotency-Key": key ?? crypto.randomUUID() }
          : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error(
      "Cannot reach the API. Check that the development server is running.",
    );
  }
  const text = await response.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("The API is temporarily unavailable. Please try again.");
  }
  if (!response.ok) throw new Error(data.error ?? "Request failed");
  return data;
}
