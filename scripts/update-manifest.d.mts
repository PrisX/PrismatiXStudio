export interface Fragment {
  platforms: Record<string, {name: string; signature: string}>;
}

export interface Manifest {
  version: string;
  notes: string;
  pub_date: string;
  page: string;
  platforms: Record<string, {signature: string; url: string}>;
}

export function releaseAssetName(file: string): string;
export function collectFragment(bundle: string, options?: {platform?: string; arch?: string}): Fragment;
export function assembleManifest(options: {fragments: Fragment[]; version: string; downloadBase: string; page: string; notes?: string; pubDate?: Date; allowHttp?: boolean}): Manifest;
