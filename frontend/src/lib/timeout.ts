export function appError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

// Without this, a write made while offline waits forever, so a form would look stuck.
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer!: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(appError("app/timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
