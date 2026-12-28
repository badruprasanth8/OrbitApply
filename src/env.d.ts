// Both bundlers (rsbuild dev/build, vite build) inject import.meta.env.PROD/DEV.
// The repo has no vite/client reference, so declare the subset we use.
interface ImportMeta {
  readonly env: { readonly PROD: boolean; readonly DEV: boolean; readonly MODE: string };
}
