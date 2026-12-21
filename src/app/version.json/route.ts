export const dynamic = "force-dynamic";

export function GET() {
    return Response.json({ build: process.env.NEXT_PUBLIC_APP_BUILD }, {
        headers: { "Cache-Control": "no-store" },
    });
}
