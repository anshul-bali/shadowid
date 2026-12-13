import { getSession, extractSessionTokenFromRequest } from "@/lib/auth/session";
import { privateJson } from "@/lib/api-guard";

export async function GET(request: Request) {
  const token = extractSessionTokenFromRequest(request);
  if (!token) {
    return privateJson({ authenticated: false, user: null });
  }
  const { user } = await getSession(token);
  return privateJson({ authenticated: Boolean(user), user });
}
