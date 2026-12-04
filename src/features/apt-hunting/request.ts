import type { HuntSourceConfig, HuntSourceId } from "./types";

/**
 * The `sources` field of a threat-hunting request. Until the source list has loaded (`null`), the
 * analyst has not chosen anything, so the server default (every configured source) applies; sending
 * the empty initial selection would silently skip all reputation sources. Once shown, the selection wins.
 */
export function huntSourcesField(loaded: HuntSourceConfig[] | null, selected: HuntSourceId[]): { sources?: HuntSourceId[] } {
  return loaded ? { sources: selected } : {};
}
