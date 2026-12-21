import { verified, type Identity } from "./identity";
import { sameSite, tokenFrom } from "@/lib/security/request";
export const seconds = 5 * 24 * 60 * 60;
export interface AuthGateway {
  verifyIdToken: (token: string, checkRevoked: boolean) => Promise<unknown>;
  createSessionCookie: (
    token: string,
    options: { expiresIn: number },
  ) => Promise<string>;
  verifySessionCookie: (
    cookie: string,
    checkRevoked: boolean,
  ) => Promise<unknown>;
}
export async function readSession(
  cookie: string | undefined,
  gateway: () => AuthGateway,
) {
  if (!cookie || cookie.length > 8192) return null;
  try {
    return verified(await gateway().verifySessionCookie(cookie, true));
  } catch {
    return null;
  }
}
export async function exchange(
  request: Request,
  options: {
    origin: string | null;
    allow: () => boolean;
    gateway: () => AuthGateway;
    initialize: (i: Identity) => Promise<void>;
  },
): Promise<{ status: number; cookie?: string }> {
  if (!sameSite(request, options.origin)) return { status: 403 };
  if (!options.allow()) return { status: 429 };
  const token = await tokenFrom(request);
  if (!token) return { status: 400 };
  let auth: AuthGateway;
  try {
    auth = options.gateway();
  } catch {
    return { status: 503 };
  }
  try {
    const i = verified(await auth.verifyIdToken(token, true), true);
    if (!i) return { status: 401 };
    const cookie = await auth.createSessionCookie(token, {
      expiresIn: seconds * 1000,
    });
    try {
      await options.initialize(i);
    } catch {
      // The authenticated dashboard can still render its explicit setup state.
      return { status: 202, cookie };
    }
    return { status: 200, cookie };
  } catch {
    return { status: 401 };
  }
}
