const here = import.meta.url;
export async function resolve(specifier, context, nextResolve) {
  const fromFrontend = context.parentURL?.includes("/frontend/");
  if (fromFrontend && (specifier === "firebase" || specifier.startsWith("firebase/") || specifier.startsWith("@firebase/"))) {
    return nextResolve(specifier, { ...context, parentURL: here });
  }
  return nextResolve(specifier, context);
}
