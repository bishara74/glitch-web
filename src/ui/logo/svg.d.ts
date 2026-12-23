/* Next types every .svg as `any`, and only once it has been built. */
declare module "./logo/*.svg" {
  const file: import("next/image").StaticImageData;
  export default file;
}
