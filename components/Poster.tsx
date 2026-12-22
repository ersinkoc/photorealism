/** A finished render of the default scene, on screen from the first paint until the live one is ready. */
export function Poster({ shown = true }: { shown?: boolean }) {
  // a plain img: the site is a static export, and the file is already sized and compressed
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="poster" src="/poster.webp" alt="" fetchPriority="high" data-shown={shown} />;
}
