/* Branche d hébergement des visuels pub, jamais fusionnée : Meta doit pouvoir lire les images. */
export function onRequest() {
  return new Response("User-agent: *\nAllow: /assets/img/pub-janv/\nDisallow: /\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
