/**
 * Outbound Skip URL guard (Part 2.8).
 *
 * Refuses non-`https:` Skip API URLs unless the host is loopback (`localhost`, `127.0.0.1`,
 * or `::1`), preventing the organization API key from being transmitted in cleartext.
 */

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Parses and validates a Skip API URL before credentials are sent to it.
 * Allows `https:` for any host, and `http:` only for loopback hosts.
 */
export function AssertSafeSkipURL(urlString: string): URL {
    let parsed: URL;
    try {
        parsed = new URL(urlString);
    } catch {
        throw new Error(`Invalid Skip URL: "${urlString}".`);
    }
    if (parsed.protocol === 'https:') {
        return parsed;
    }
    if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
        return parsed;
    }
    throw new Error(
        `Refusing to send Skip credentials over non-HTTPS URL "${urlString}". ` +
        `Only https: or loopback (localhost, 127.0.0.1, ::1) is permitted.`,
    );
}
