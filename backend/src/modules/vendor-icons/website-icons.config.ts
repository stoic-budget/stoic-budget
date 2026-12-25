/**
 * Whether website icons are fetched at all. Off unless an administrator sets
 * WEBSITE_ICONS_ENABLED=true: each icon is a request to DuckDuckGo that names
 * a company someone on this server pays, and a privacy-first app does not make
 * that request until the person running the server agrees to it.
 */
export function websiteIconsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.WEBSITE_ICONS_ENABLED?.trim().toLowerCase() === 'true';
}
