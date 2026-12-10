import { NextResponse, type NextRequest } from "next/server";

/** Private mode was removed. An old /private address, or any path under it, goes to Home. */
const home = (request: NextRequest) => NextResponse.redirect(new URL("/", request.url), 303);

export function GET(request: NextRequest) { return home(request); }
export function HEAD(request: NextRequest) { return home(request); }
export function POST(request: NextRequest) { return home(request); }
