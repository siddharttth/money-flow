import { NextResponse, type NextRequest } from 'next/server';
import { jwtVerify } from 'jose';

/**
 * THE DOOR, AT THE EDGE
 * ---------------------
 * Who may see which page is decided here, before any page is rendered, in the region nearest
 * the visitor. The app's layout used to read the session cookie itself, which made every page
 * — and every click from one page to another — a trip to the server in the US to be rendered
 * fresh. With the check here the pages themselves are static files, served from the edge.
 *
 * This is only the page gate. Every API route still checks the session itself and answers 401.
 */

const COOKIE = 'mf_session';
const PROTECTED = ['/dashboard', '/expenses', '/income', '/people', '/analytics', '/goals', '/settings', '/investments'];

async function signedIn(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get(COOKIE)?.value;
  const secret = process.env.AUTH_SECRET;
  if (!token || !secret) return false;
  try {
    await jwtVerify(token, new TextEncoder().encode(secret));
    return true;
  } catch {
    return false;
  }
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isAuthPage = pathname === '/login' || pathname === '/register';
  const isProtected = PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!isAuthPage && !isProtected) return NextResponse.next();

  const ok = await signedIn(req);
  if (isProtected && !ok) return NextResponse.redirect(new URL('/login', req.url));
  if (isAuthPage && ok) return NextResponse.redirect(new URL('/dashboard', req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ['/login', '/register', '/dashboard/:path*', '/expenses/:path*', '/income/:path*', '/people/:path*', '/analytics/:path*', '/goals/:path*', '/settings/:path*', '/investments/:path*'],
};
