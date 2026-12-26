// Without an explicit route Next would render the locale home page at this path.
export function GET() {
    return new Response(null, { status: 410 });
}
